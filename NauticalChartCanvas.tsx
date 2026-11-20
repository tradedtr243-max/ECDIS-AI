"use client";

import React, { useState, useRef, useMemo } from "react";
import {
  ZoomIn,
  ZoomOut,
  Crosshair,
  Layers,
  Compass,
  PlusCircle,
  AlertTriangle,
  ShieldCheck,
  Navigation,
  Ruler,
  MapPin,
} from "lucide-react";
import {
  calculateDistanceNm,
  calculateBearingDeg,
  calculateCpaTcpa,
  formatLatDms,
  formatLonDms,
} from "@/lib/navigation-math";
import type { HydrographicFeatureSet } from "@/db/schema";

export interface ChartCellData {
  id: number;
  cellId: string;
  title: string;
  region: string;
  provider: string;
  licenseType: string;
  format: string;
  scale: string;
  editionNumber: number;
  updateNumber: number;
  issuedDate: string;
  expirationDate: string;
  status: string;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  centerLat: number;
  centerLon: number;
  depthSoundingsCount: number;
  featuresJson: HydrographicFeatureSet;
}

export interface WaypointItem {
  id?: number;
  sequenceNumber: number;
  name: string;
  latitude: number;
  longitude: number;
  plannedSpeedKnots: number;
  legBearingDeg: number;
  legDistanceNm: number;
  chartSoundingMeters?: number | null;
  hazardWarning?: string | null;
}

export interface AisTargetItem {
  id: number;
  mmsi: string;
  imoNumber?: string | null;
  vesselName: string;
  callSign?: string | null;
  vesselType: string;
  navStatus: string;
  latitude: number;
  longitude: number;
  sogKnots: number;
  cogDeg: number;
  headingDeg?: number | null;
  destination?: string | null;
  eta?: string | null;
  draftMeters?: number | null;
  lengthMeters?: number | null;
  beamMeters?: number | null;
  dataSource: string;
  lastSignalAt: string;
}

interface NauticalChartCanvasProps {
  charts: ChartCellData[];
  selectedChart: ChartCellData;
  onSelectChart: (chart: ChartCellData) => void;
  ownPosition: {
    lat: number;
    lon: number;
    sogKnots: number;
    cogDeg: number;
    headingDeg: number;
    accuracyMeters: number;
    source: "hardware_gps" | "simulated_demo" | "unavailable";
  };
  positionHistory: Array<{ lat: number; lon: number }>;
  safetyContourMeters: number;
  safetyDepthMeters: number;
  waypoints: WaypointItem[];
  routeSafetyVerified: boolean;
  aisTargets: AisTargetItem[];
  selectedAisMmsi: string | null;
  onSelectAisTarget: (mmsi: string) => void;
  onAddWaypointFromChart: (lat: number, lon: number) => void;
  isOffline: boolean;
  language: "en" | "ar";
}

export default function NauticalChartCanvas({
  charts,
  selectedChart,
  onSelectChart,
  ownPosition,
  positionHistory,
  safetyContourMeters,
  safetyDepthMeters,
  waypoints,
  routeSafetyVerified,
  aisTargets,
  selectedAisMmsi,
  onSelectAisTarget,
  onAddWaypointFromChart,
  isOffline,
  language,
}: NauticalChartCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Viewport center & zoom factor (degrees span)
  const [centerLat, setCenterLat] = useState<number>(selectedChart.centerLat);
  const [centerLon, setCenterLon] = useState<number>(selectedChart.centerLon);
  const [zoomSpanDeg, setZoomSpanDeg] = useState<number>(
    Math.max(0.18, selectedChart.maxLat - selectedChart.minLat)
  );

  // Panning state
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(
    null
  );

  // Interactive modes
  const [clickAddWpMode, setClickAddWpMode] = useState(false);
  const [eblVrmActive, setEblVrmActive] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  // Chart Layers Visibility
  const [layers, setLayers] = useState({
    soundings: true,
    safetyContours: true,
    buoysLights: true,
    restrictedZones: true,
    tssLanes: true,
    aisTargets: true,
    routeOverlay: true,
    graticuleGrid: true,
    seamarkAttribution: true,
  });

  // Sync center when user switches chart cell
  const [prevCellId, setPrevCellId] = useState(selectedChart.cellId);
  if (selectedChart.cellId !== prevCellId) {
    setPrevCellId(selectedChart.cellId);
    setCenterLat(selectedChart.centerLat);
    setCenterLon(selectedChart.centerLon);
    setZoomSpanDeg(
      Math.max(0.18, selectedChart.maxLat - selectedChart.minLat)
    );
  }

  const viewWidth = 1200;
  const viewHeight = 760;
  const aspect = viewWidth / viewHeight;
  const latSpan = zoomSpanDeg;
  const lonSpan = zoomSpanDeg * aspect;

  const minLatView = centerLat - latSpan / 2;
  const maxLatView = centerLat + latSpan / 2;
  const minLonView = centerLon - lonSpan / 2;
  const maxLonView = centerLon + lonSpan / 2;

  // Coordinate converters: Geographic (lat, lon) <-> SVG (x, y)
  const project = (lat: number, lon: number): [number, number] => {
    const x = ((lon - minLonView) / lonSpan) * viewWidth;
    const y = ((maxLatView - lat) / latSpan) * viewHeight;
    return [x, y];
  };

  const unproject = (clientX: number, clientY: number): { lat: number; lon: number } | null => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    const lon = minLonView + relX * lonSpan;
    const lat = maxLatView - relY * latSpan;
    return {
      lat: Number(lat.toFixed(5)),
      lon: Number(lon.toFixed(5)),
    };
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.18 : 0.84;
    setZoomSpanDeg((prev) => Math.min(1.5, Math.max(0.04, prev * factor)));
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (clickAddWpMode) {
      const pt = unproject(e.clientX, e.clientY);
      if (pt) {
        onAddWaypointFromChart(pt.lat, pt.lon);
      }
      return;
    }
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const pt = unproject(e.clientX, e.clientY);
    if (pt) setCursorCoords(pt);

    if (!isDragging || !dragStart || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    const dLon = (dx / rect.width) * lonSpan;
    const dLat = (dy / rect.height) * latSpan;

    setCenterLon((prev) => prev - dLon);
    setCenterLat((prev) => prev + dLat);
    setDragStart({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    setDragStart(null);
  };

  // Compute dynamic chart scale ratio (e.g. 1:25,000)
  const computedScaleText = useMemo(() => {
    const approxScale = Math.round((zoomSpanDeg / 0.24) * 25000);
    return `1:${approxScale.toLocaleString()}`;
  }, [zoomSpanDeg]);

  // Check if Own Ship is inside selected chart cell coverage
  const isVesselInsideChart =
    ownPosition.lat >= selectedChart.minLat &&
    ownPosition.lat <= selectedChart.maxLat &&
    ownPosition.lon >= selectedChart.minLon &&
    ownPosition.lon <= selectedChart.maxLon;

  // Evaluate AIS targets with CPA/TCPA relative to Own Ship
  const evaluatedAisTargets = useMemo(() => {
    return aisTargets.map((t) => {
      const cpa = calculateCpaTcpa(
        ownPosition.lat,
        ownPosition.lon,
        ownPosition.sogKnots,
        ownPosition.cogDeg,
        t.latitude,
        t.longitude,
        t.sogKnots,
        t.cogDeg
      );
      return { ...t, ...cpa };
    });
  }, [aisTargets, ownPosition]);

  // Generate graticule grid lines
  const gridStep = zoomSpanDeg > 0.5 ? 0.1 : zoomSpanDeg > 0.18 ? 0.05 : 0.02;
  const latLines: number[] = [];
  const lonLines: number[] = [];

  for (
    let lat = Math.floor(minLatView / gridStep) * gridStep;
    lat <= maxLatView;
    lat += gridStep
  ) {
    latLines.push(Number(lat.toFixed(4)));
  }
  for (
    let lon = Math.floor(minLonView / gridStep) * gridStep;
    lon <= maxLonView;
    lon += gridStep
  ) {
    lonLines.push(Number(lon.toFixed(4)));
  }

  const features = selectedChart.featuresJson;
  const [ownX, ownY] = project(ownPosition.lat, ownPosition.lon);

  // EBL / VRM measurement from Own Ship to Cursor
  const eblVrmMeasurement = useMemo(() => {
    if (!cursorCoords) return null;
    const rangeNm = calculateDistanceNm(
      ownPosition.lat,
      ownPosition.lon,
      cursorCoords.lat,
      cursorCoords.lon
    );
    const trueBearing = calculateBearingDeg(
      ownPosition.lat,
      ownPosition.lon,
      cursorCoords.lat,
      cursorCoords.lon
    );
    const magBearing = Number(((trueBearing - 3.2 + 360) % 360).toFixed(1)); // +3.2°E Red Sea variation
    const [curX, curY] = project(cursorCoords.lat, cursorCoords.lon);
    const radiusPx = Math.hypot(curX - ownX, curY - ownY);
    return { rangeNm, trueBearing, magBearing, curX, curY, radiusPx };
  }, [cursorCoords, ownPosition.lat, ownPosition.lon, ownX, ownY]);

  return (
    <div className="relative w-full h-full bg-[#060D1A] overflow-hidden select-none flex flex-col">
      {/* Outdated Chart or Coverage Warning Banner */}
      {(selectedChart.status !== "up_to_date" || !isVesselInsideChart) && (
        <div className="z-20 bg-amber-950/95 border-b border-amber-500/70 px-4 py-1.5 flex items-center justify-between text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
            <span className="font-semibold">
              {selectedChart.status !== "up_to_date"
                ? language === "ar"
                  ? `تحذير هيدروغرافي: خلية الخريطة ${selectedChart.cellId} (${selectedChart.title}) قديمة وتحتاج لتحديث رسمي!`
                  : `HYDROGRAPHIC WARNING: Chart Cell ${selectedChart.cellId} (${selectedChart.title}) is OUTDATED (Ed. ${selectedChart.editionNumber} Upd. ${selectedChart.updateNumber}). Verify against official Notices to Mariners.`
                : language === "ar"
                ? `تنبيه: موقع السفينة الحالي خارج حدود خلية الخريطة المعروضة (${selectedChart.cellId}).`
                : `COVERAGE NOTICE: Own-ship position lies outside currently viewed chart cell (${selectedChart.cellId}).`}
            </span>
          </div>
          {!isVesselInsideChart && (
            <button
              onClick={() => {
                const suz = charts.find((c) => c.cellId === "ENC-SUZ-101");
                if (suz) onSelectChart(suz);
              }}
              className="px-2.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-100 hover:bg-amber-500/30 font-mono text-[11px]"
            >
              {language === "ar" ? "العودة لخريطة السفينة" : "Switch to Vessel Cell"}
            </button>
          )}
        </div>
      )}

      {/* Main Interactive SVG Hydrographic Canvas */}
      <div className="relative flex-1 w-full h-full">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          preserveAspectRatio="none"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          className={`w-full h-full ${
            clickAddWpMode
              ? "cursor-crosshair"
              : isDragging
              ? "cursor-grabbing"
              : "cursor-grab"
          }`}
        >
          <defs>
            <radialGradient id="deepOceanGrad" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#091931" />
              <stop offset="100%" stopColor="#050C18" />
            </radialGradient>
            <pattern
              id="dangerHatch"
              width="12"
              height="12"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="12"
                stroke="#FF3B30"
                strokeWidth="2"
                strokeOpacity="0.45"
              />
            </pattern>
            <pattern
              id="militaryHatch"
              width="14"
              height="14"
              patternTransform="rotate(-45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="14"
                stroke="#F59E0B"
                strokeWidth="1.8"
                strokeOpacity="0.4"
              />
            </pattern>
          </defs>

          {/* Deep Water Base Background */}
          <rect
            x="0"
            y="0"
            width={viewWidth}
            height={viewHeight}
            fill="url(#deepOceanGrad)"
          />

          {/* Chart Cell Coverage Boundary Box */}
          {(() => {
            const [x1, y1] = project(selectedChart.maxLat, selectedChart.minLon);
            const [x2, y2] = project(selectedChart.minLat, selectedChart.maxLon);
            return (
              <rect
                x={Math.min(x1, x2)}
                y={Math.min(y1, y2)}
                width={Math.abs(x2 - x1)}
                height={Math.abs(y2 - y1)}
                fill="none"
                stroke={
                  selectedChart.status === "up_to_date" ? "#00E5FF" : "#F59E0B"
                }
                strokeWidth="1.5"
                strokeDasharray="8 4"
                strokeOpacity="0.45"
              />
            );
          })()}

          {/* 1. Geographic Graticule Grid (Lat/Lon lines) */}
          {layers.graticuleGrid && (
            <g>
              {latLines.map((lat) => {
                const [, y] = project(lat, centerLon);
                return (
                  <g key={`lat-${lat}`}>
                    <line
                      x1={0}
                      y1={y}
                      x2={viewWidth}
                      y2={y}
                      stroke="#1E3A5F"
                      strokeWidth="0.7"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={10}
                      y={y - 4}
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {formatLatDms(lat)}
                    </text>
                  </g>
                );
              })}
              {lonLines.map((lon) => {
                const [x] = project(centerLat, lon);
                return (
                  <g key={`lon-${lon}`}>
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={viewHeight}
                      stroke="#1E3A5F"
                      strokeWidth="0.7"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={x + 4}
                      y={viewHeight - 10}
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {formatLonDms(lon)}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* 2. Safety & Depth Contours (IHO S-52) */}
          {layers.safetyContours &&
            (features.depthContours || []).map((contour, idx) => {
              const pts = contour.points
                .map(([lat, lon]) => project(lat, lon).join(","))
                .join(" ");
              const isSafetyContour =
                Math.abs(contour.depthMeters - safetyContourMeters) <= 2.5 ||
                contour.depthMeters <= safetyContourMeters;
              return (
                <g key={`contour-${idx}`}>
                  <polyline
                    points={pts}
                    fill="none"
                    stroke={isSafetyContour ? "#00E5FF" : "#38BDF8"}
                    strokeWidth={isSafetyContour ? "2.4" : "1.2"}
                    strokeDasharray={isSafetyContour ? "none" : "5 3"}
                    strokeOpacity={isSafetyContour ? "0.85" : "0.45"}
                  />
                  {contour.points[1] && (
                    <text
                      x={project(contour.points[1][0], contour.points[1][1])[0] + 6}
                      y={project(contour.points[1][0], contour.points[1][1])[1]}
                      fill={isSafetyContour ? "#00E5FF" : "#7DD3FC"}
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {contour.depthMeters}m
                    </text>
                  )}
                </g>
              );
            })}

          {/* 3. Coastlines & Landmasses */}
          {(features.coastlines || []).map((coast, idx) => {
            const pts = coast.points
              .map(([lat, lon]) => project(lat, lon).join(","))
              .join(" ");
            const [labelX, labelY] = project(
              coast.points[0][0],
              coast.points[0][1]
            );
            return (
              <g key={`coast-${idx}`}>
                <polygon
                  points={pts}
                  fill="#172130"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeOpacity="0.8"
                />
                <text
                  x={Math.min(viewWidth - 180, Math.max(20, labelX + 12))}
                  y={Math.min(viewHeight - 30, Math.max(30, labelY + 24))}
                  fill="#94A3B8"
                  fontSize="11"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  {coast.name}
                </text>
              </g>
            );
          })}

          {/* 4. Restricted & Shallow Danger Zones */}
          {layers.restrictedZones &&
            (features.restrictedZones || []).map((zone) => {
              const pts = zone.polygon
                .map(([lat, lon]) => project(lat, lon).join(","))
                .join(" ");
              const [cx, cy] = project(zone.polygon[0][0], zone.polygon[0][1]);
              const isCritical = zone.severity === "critical";
              return (
                <g key={zone.id}>
                  <polygon
                    points={pts}
                    fill={
                      isCritical ? "url(#dangerHatch)" : "url(#militaryHatch)"
                    }
                    stroke={isCritical ? "#FF3B30" : "#F59E0B"}
                    strokeWidth="2"
                    strokeDasharray="6 3"
                  />
                  <rect
                    x={cx + 6}
                    y={cy + 6}
                    width={215}
                    height={30}
                    rx="4"
                    fill="#091324"
                    fillOpacity="0.88"
                    stroke={isCritical ? "#FF3B30" : "#F59E0B"}
                    strokeWidth="1"
                  />
                  <text
                    x={cx + 12}
                    y={cy + 20}
                    fill={isCritical ? "#FCA5A5" : "#FDE68A"}
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    ⚠ {zone.name}
                  </text>
                  <text
                    x={cx + 12}
                    y={cy + 31}
                    fill="#94A3B8"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {zone.minDepthMeters
                      ? `Min Sounding: ${zone.minDepthMeters}m (< ${safetyContourMeters}m Safety)`
                      : zone.category.replace(/_/g, " ").toUpperCase()}
                  </text>
                </g>
              );
            })}

          {/* 5. Traffic Separation Scheme (TSS) Lanes */}
          {layers.tssLanes &&
            (features.tssLanes || []).map((lane) => {
              const pts = lane.points
                .map(([lat, lon]) => project(lat, lon).join(","))
                .join(" ");
              const midIdx = Math.floor(lane.points.length / 2);
              const [mx, my] = project(
                lane.points[midIdx][0],
                lane.points[midIdx][1]
              );
              return (
                <g key={lane.id}>
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="#D946EF"
                    strokeWidth="10"
                    strokeOpacity="0.14"
                  />
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="#E879F9"
                    strokeWidth="1.6"
                    strokeDasharray="8 5"
                    strokeOpacity="0.7"
                  />
                  <text
                    x={mx + 8}
                    y={my}
                    fill="#F0ABFC"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    ⇧ {lane.name}
                  </text>
                </g>
              );
            })}

          {/* 6. Hydrographic Depth Soundings (meters) */}
          {layers.soundings &&
            (features.soundings || []).map((s, idx) => {
              const [sx, sy] = project(s.lat, s.lon);
              const isShallow = s.depthMeters <= safetyContourMeters;
              const isVeryShallow = s.depthMeters <= safetyDepthMeters;
              const whole = Math.floor(s.depthMeters);
              const dec = Math.round((s.depthMeters - whole) * 10);
              return (
                <g key={`snd-${idx}`}>
                  {isShallow && (
                    <circle
                      cx={sx}
                      cy={sy - 3}
                      r="13"
                      fill={isVeryShallow ? "#FF3B30" : "#F59E0B"}
                      fillOpacity="0.16"
                    />
                  )}
                  <text
                    x={sx}
                    y={sy}
                    textAnchor="middle"
                    fill={
                      isVeryShallow
                        ? "#FF6B6B"
                        : isShallow
                        ? "#FBBF24"
                        : "#93C5FD"
                    }
                    fontSize="11"
                    fontFamily="monospace"
                    fontWeight={isShallow ? "bold" : "normal"}
                  >
                    {whole}
                    <tspan fontSize="8" dy="3">
                      {dec > 0 ? dec : ""}
                    </tspan>
                  </text>
                </g>
              );
            })}

          {/* 7. IALA Buoys, Beacons & Sector Lighthouses */}
          {layers.buoysLights &&
            (features.buoysAndBeacons || []).map((b) => {
              const [bx, by] = project(b.lat, b.lon);
              let color = "#FBBF24";
              if (b.type === "port_hand") color = "#EF4444"; // IALA A Red Port
              if (b.type === "starboard_hand") color = "#10B981"; // IALA A Green Starboard
              if (b.type === "safe_water") color = "#F8FAFC";
              if (b.type === "isolated_danger") color = "#F43F5E";

              return (
                <g key={b.id}>
                  {/* Light range halo */}
                  <circle
                    cx={bx}
                    cy={by}
                    r={b.type === "lighthouse" ? 18 : 11}
                    fill={color}
                    fillOpacity="0.18"
                    stroke={color}
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  {/* Symbol */}
                  {b.type === "lighthouse" ? (
                    <polygon
                      points={`${bx},${by - 8} ${bx + 7},${by + 6} ${bx - 7},${by + 6}`}
                      fill="#FACC15"
                      stroke="#060D1A"
                      strokeWidth="1.5"
                    />
                  ) : (
                    <circle
                      cx={bx}
                      cy={by}
                      r="5"
                      fill={color}
                      stroke="#060D1A"
                      strokeWidth="1.5"
                    />
                  )}
                  <text
                    x={bx + 10}
                    y={by - 2}
                    fill="#E2E8F0"
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="600"
                  >
                    {b.name}
                  </text>
                  <text
                    x={bx + 10}
                    y={by + 9}
                    fill={color}
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {b.characteristic}
                  </text>
                </g>
              );
            })}

          {/* 8. Active Planned Route & XTD Safety Corridor */}
          {layers.routeOverlay && waypoints.length > 0 && (
            <g>
              {/* Route Legs */}
              {waypoints.map((wp, idx) => {
                if (idx === 0) return null;
                const prev = waypoints[idx - 1];
                const [x1, y1] = project(prev.latitude, prev.longitude);
                const [x2, y2] = project(wp.latitude, wp.longitude);
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;
                const hasHazard =
                  Boolean(wp.hazardWarning) || !routeSafetyVerified;

                return (
                  <g key={`leg-${idx}`}>
                    {/* XTD Port/Starboard Corridor */}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={hasHazard ? "#FF3B30" : "#00E5FF"}
                      strokeWidth="22"
                      strokeOpacity="0.12"
                      strokeLinecap="round"
                    />
                    {/* Planned Track Line */}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={hasHazard ? "#FF3B30" : "#00E5FF"}
                      strokeWidth="2.8"
                      strokeDasharray={hasHazard ? "8 4" : "none"}
                    />
                    {/* Leg Bearing & Distance Label */}
                    <rect
                      x={midX - 48}
                      y={midY - 10}
                      width="96"
                      height="18"
                      rx="3"
                      fill="#060D1A"
                      fillOpacity="0.88"
                      stroke={hasHazard ? "#FF3B30" : "#00E5FF"}
                      strokeWidth="0.8"
                    />
                    <text
                      x={midX}
                      y={midY + 2}
                      textAnchor="middle"
                      fill={hasHazard ? "#FCA5A5" : "#67E8F9"}
                      fontSize="9.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      {wp.legBearingDeg.toFixed(0).padStart(3, "0")}°T |{" "}
                      {wp.legDistanceNm.toFixed(2)} NM
                    </text>
                  </g>
                );
              })}

              {/* Waypoint Circles & Labels */}
              {waypoints.map((wp) => {
                const [wx, wy] = project(wp.latitude, wp.longitude);
                const hasWarn = Boolean(wp.hazardWarning);
                return (
                  <g key={`wp-${wp.sequenceNumber}`}>
                    <circle
                      cx={wx}
                      cy={wy}
                      r="11"
                      fill="none"
                      stroke={hasWarn ? "#FF3B30" : "#00E5FF"}
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                    />
                    <circle
                      cx={wx}
                      cy={wy}
                      r="5"
                      fill={hasWarn ? "#FF3B30" : "#00E5FF"}
                      stroke="#060D1A"
                      strokeWidth="1.5"
                    />
                    <text
                      x={wx + 14}
                      y={wy + 3}
                      fill={hasWarn ? "#FCA5A5" : "#F8FAFC"}
                      fontSize="10.5"
                      fontFamily="monospace"
                      fontWeight="bold"
                    >
                      WP-{wp.sequenceNumber}: {wp.name}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* 9. AIS Targets & CPA/TCPA Vectors */}
          {layers.aisTargets &&
            !isOffline &&
            evaluatedAisTargets.map((target) => {
              const [tx, ty] = project(target.latitude, target.longitude);
              const isSelected = selectedAisMmsi === target.mmsi;
              const isCritical = target.collisionRisk === "critical";
              const isWarning = target.collisionRisk === "warning";
              const strokeColor = isCritical
                ? "#FF3B30"
                : isWarning
                ? "#F59E0B"
                : "#38BDF8";

              // Velocity vector endpoint (6-minute projection)
              const vecLat =
                target.latitude +
                ((target.sogKnots * 0.1) / 60) *
                  Math.cos((target.cogDeg * Math.PI) / 180);
              const vecLon =
                target.longitude +
                ((target.sogKnots * 0.1) / 60) *
                  Math.sin((target.cogDeg * Math.PI) / 180);
              const [vx, vy] = project(vecLat, vecLon);

              return (
                <g
                  key={target.mmsi}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectAisTarget(target.mmsi);
                  }}
                  className="cursor-pointer"
                >
                  {(isCritical || isWarning || isSelected) && (
                    <circle
                      cx={tx}
                      cy={ty}
                      r={isSelected ? "20" : "16"}
                      fill={strokeColor}
                      fillOpacity="0.16"
                      stroke={strokeColor}
                      strokeWidth="1.5"
                      strokeDasharray={isSelected ? "none" : "4 2"}
                    />
                  )}
                  {/* Velocity vector */}
                  <line
                    x1={tx}
                    y1={ty}
                    x2={vx}
                    y2={vy}
                    stroke={strokeColor}
                    strokeWidth="1.8"
                    strokeDasharray="3 2"
                  />
                  {/* Rotated AIS Vessel Triangle */}
                  <g
                    transform={`translate(${tx}, ${ty}) rotate(${
                      target.headingDeg ?? target.cogDeg
                    })`}
                  >
                    <polygon
                      points="0,-10 7,8 -7,8"
                      fill={strokeColor}
                      fillOpacity="0.85"
                      stroke="#060D1A"
                      strokeWidth="1.5"
                    />
                  </g>
                  <text
                    x={tx + 12}
                    y={ty - 4}
                    fill={strokeColor}
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {target.vesselName}
                  </text>
                  <text
                    x={tx + 12}
                    y={ty + 7}
                    fill="#94A3B8"
                    fontSize="9"
                    fontFamily="monospace"
                  >
                    {target.sogKnots.toFixed(1)}kn · CPA {target.cpaNm}NM (
                    {target.dataSource === "live_provider" ? "LIVE" : "DEMO"})
                  </text>
                </g>
              );
            })}

          {/* 10. Own-Ship Position History Trail & Symbol */}
          {positionHistory.length > 1 && (
            <polyline
              points={positionHistory
                .map((p) => project(p.lat, p.lon).join(","))
                .join(" ")}
              fill="none"
              stroke="#10B981"
              strokeWidth="1.8"
              strokeDasharray="2 3"
            />
          )}

          {ownPosition.source !== "unavailable" && (
            <g>
              {/* Heading / COG Vector Line */}
              {(() => {
                const headLat =
                  ownPosition.lat +
                  ((Math.max(4, ownPosition.sogKnots) * 0.15) / 60) *
                    Math.cos((ownPosition.cogDeg * Math.PI) / 180);
                const headLon =
                  ownPosition.lon +
                  ((Math.max(4, ownPosition.sogKnots) * 0.15) / 60) *
                    Math.sin((ownPosition.cogDeg * Math.PI) / 180);
                const [hx, hy] = project(headLat, headLon);
                return (
                  <line
                    x1={ownX}
                    y1={ownY}
                    x2={hx}
                    y2={hy}
                    stroke="#10B981"
                    strokeWidth="2.2"
                  />
                );
              })()}
              {/* S-52 Double Circle + Crosshair Own-Ship Symbol */}
              <circle
                cx={ownX}
                cy={ownY}
                r="14"
                fill="#10B981"
                fillOpacity="0.2"
                stroke="#10B981"
                strokeWidth="2"
              />
              <circle
                cx={ownX}
                cy={ownY}
                r="5"
                fill="#10B981"
                stroke="#060D1A"
                strokeWidth="1.5"
              />
              <text
                x={ownX + 18}
                y={ownY - 4}
                fill="#10B981"
                fontSize="11"
                fontFamily="monospace"
                fontWeight="bold"
              >
                OWN SHIP (
                {ownPosition.source === "hardware_gps" ? "LIVE GPS" : "SIM"})
              </text>
              <text
                x={ownX + 18}
                y={ownY + 8}
                fill="#A7F3D0"
                fontSize="9.5"
                fontFamily="monospace"
              >
                {ownPosition.sogKnots.toFixed(1)} kn |{" "}
                {ownPosition.cogDeg.toFixed(1)}°T
              </text>
            </g>
          )}

          {/* 11. EBL (Electronic Bearing Line) & VRM (Variable Range Marker) */}
          {eblVrmActive && eblVrmMeasurement && (
            <g>
              <circle
                cx={ownX}
                cy={ownY}
                r={eblVrmMeasurement.radiusPx}
                fill="none"
                stroke="#FACC15"
                strokeWidth="1.5"
                strokeDasharray="6 4"
              />
              <line
                x1={ownX}
                y1={ownY}
                x2={eblVrmMeasurement.curX}
                y2={eblVrmMeasurement.curY}
                stroke="#FACC15"
                strokeWidth="1.8"
                strokeDasharray="8 3"
              />
              <rect
                x={eblVrmMeasurement.curX + 12}
                y={eblVrmMeasurement.curY - 26}
                width="185"
                height="34"
                rx="4"
                fill="#060D1A"
                fillOpacity="0.92"
                stroke="#FACC15"
                strokeWidth="1.2"
              />
              <text
                x={eblVrmMeasurement.curX + 18}
                y={eblVrmMeasurement.curY - 12}
                fill="#FACC15"
                fontSize="10.5"
                fontFamily="monospace"
                fontWeight="bold"
              >
                EBL: {eblVrmMeasurement.trueBearing.toFixed(1)}°T (
                {eblVrmMeasurement.magBearing.toFixed(1)}°M)
              </text>
              <text
                x={eblVrmMeasurement.curX + 18}
                y={eblVrmMeasurement.curY + 1}
                fill="#FEF08A"
                fontSize="10"
                fontFamily="monospace"
              >
                VRM: {eblVrmMeasurement.rangeNm.toFixed(2)} NM
              </text>
            </g>
          )}
        </svg>

        {/* Top-Left Chart Cell Selector & Freshness Pill */}
        <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-2">
          <div className="bg-[#0B1528]/95 backdrop-blur-md border border-slate-700/80 rounded-lg px-3 py-1.5 flex items-center gap-2.5 shadow-xl">
            <Compass className="w-4 h-4 text-cyan-400" />
            <select
              aria-label="Select ENC Chart Cell"
              value={selectedChart.cellId}
              onChange={(e) => {
                const found = charts.find((c) => c.cellId === e.target.value);
                if (found) onSelectChart(found);
              }}
              className="bg-transparent text-xs font-mono font-semibold text-slate-100 focus:outline-none cursor-pointer"
            >
              {charts.map((c) => (
                <option
                  key={c.cellId}
                  value={c.cellId}
                  className="bg-[#0B1528] text-slate-100"
                >
                  {c.cellId} — {c.title} ({c.scale})
                </option>
              ))}
            </select>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase flex items-center gap-1 ${
                selectedChart.status === "up_to_date"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
              }`}
            >
              {selectedChart.status === "up_to_date" ? (
                <>
                  <ShieldCheck className="w-3 h-3" /> ENC VERIFIED
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3" /> OUTDATED
                </>
              )}
            </span>
          </div>

          <div className="bg-[#0B1528]/90 backdrop-blur-md border border-slate-700/70 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-300">
            SCALE <span className="text-cyan-400 font-bold">{computedScaleText}</span>{" "}
            | SAFETY CONTOUR{" "}
            <span className="text-cyan-400 font-bold">{safetyContourMeters}m</span>
          </div>
        </div>

        {/* Top-Right Interactive Chart Controls & Layers */}
        <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
          <button
            onClick={() => setEblVrmActive((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition flex items-center gap-1.5 ${
              eblVrmActive
                ? "bg-amber-500/25 border-amber-400 text-amber-200 shadow-lg"
                : "bg-[#0B1528]/90 border-slate-700/80 text-slate-300 hover:border-cyan-500/50"
            }`}
            title="Electronic Bearing Line & Variable Range Marker"
          >
            <Ruler className="w-3.5 h-3.5" />
            EBL/VRM
          </button>

          <button
            onClick={() => setClickAddWpMode((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition flex items-center gap-1.5 ${
              clickAddWpMode
                ? "bg-cyan-500/25 border-cyan-400 text-cyan-200 shadow-lg"
                : "bg-[#0B1528]/90 border-slate-700/80 text-slate-300 hover:border-cyan-500/50"
            }`}
          >
            <PlusCircle className="w-3.5 h-3.5" />
            {language === "ar" ? "إضافة نقطة بالنقر" : "Plot WP"}
          </button>

          <button
            onClick={() => {
              setCenterLat(ownPosition.lat);
              setCenterLon(ownPosition.lon);
            }}
            className="p-1.5 rounded-lg bg-[#0B1528]/90 border border-slate-700/80 text-slate-200 hover:border-cyan-400 hover:text-cyan-300 transition"
            title="Center on Own Ship"
          >
            <Crosshair className="w-4 h-4" />
          </button>

          <button
            onClick={() =>
              setZoomSpanDeg((z) => Math.max(0.04, Number((z * 0.75).toFixed(4))))
            }
            className="p-1.5 rounded-lg bg-[#0B1528]/90 border border-slate-700/80 text-slate-200 hover:border-cyan-400 transition"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            onClick={() =>
              setZoomSpanDeg((z) => Math.min(1.5, Number((z * 1.3).toFixed(4))))
            }
            className="p-1.5 rounded-lg bg-[#0B1528]/90 border border-slate-700/80 text-slate-200 hover:border-cyan-400 transition"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          <div className="relative">
            <button
              onClick={() => setLayerMenuOpen((o) => !o)}
              className="px-3 py-1.5 rounded-lg bg-[#0B1528]/95 border border-slate-700/80 text-xs font-mono text-slate-200 hover:border-cyan-400 flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              {language === "ar" ? "الطبقات" : "Layers"}
            </button>

            {layerMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-[#0B1528]/98 backdrop-blur-xl border border-slate-700 rounded-xl p-3 shadow-2xl z-30 space-y-2 text-xs">
                <div className="font-semibold text-cyan-400 border-b border-slate-800 pb-1.5">
                  {language === "ar"
                    ? "طبقات الخريطة الهيدروغرافية S-52"
                    : "IHO S-52 Hydrographic Layers"}
                </div>
                {(
                  [
                    ["soundings", "Depth Soundings (m)"],
                    ["safetyContours", "Safety Contours (10m/15m/20m)"],
                    ["buoysLights", "IALA Buoys & Sector Lights"],
                    ["restrictedZones", "Restricted & Reef Hazard Zones"],
                    ["tssLanes", "TSS Traffic Separation Lanes"],
                    ["aisTargets", "AIS Vessels & CPA Vectors"],
                    ["routeOverlay", "Active Route & XTD Corridor"],
                    ["graticuleGrid", "Coordinate Graticule Grid"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between text-slate-300 cursor-pointer hover:text-white"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={layers[key]}
                      onChange={(e) =>
                        setLayers((prev) => ({
                          ...prev,
                          [key]: e.target.checked,
                        }))
                      }
                      className="accent-cyan-400 rounded"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Bottom-Left Cursor Readout & Chart Attribution */}
        <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2">
          <div className="bg-[#0B1528]/95 backdrop-blur-md border border-slate-700/80 rounded-lg px-3 py-1.5 text-[11px] font-mono text-slate-300 flex items-center gap-3">
            <span className="flex items-center gap-1 text-cyan-400">
              <MapPin className="w-3.5 h-3.5" />
              CURSOR:
            </span>
            <span>
              {cursorCoords
                ? `${formatLatDms(cursorCoords.lat)} | ${formatLonDms(
                    cursorCoords.lon
                  )}`
                : `${formatLatDms(centerLat)} | ${formatLonDms(centerLon)}`}
            </span>
            {eblVrmMeasurement && (
              <span className="text-amber-300 border-l border-slate-700 pl-2">
                BRG {eblVrmMeasurement.trueBearing.toFixed(1)}°T · RNG{" "}
                {eblVrmMeasurement.rangeNm.toFixed(2)} NM
              </span>
            )}
          </div>

          <div className="bg-[#0B1528]/85 border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-400">
            Source: {selectedChart.provider} · Ed.{selectedChart.editionNumber}/Upd.
            {selectedChart.updateNumber}
          </div>
        </div>

        {/* Bottom-Right Legend Bar */}
        <div className="absolute bottom-3 right-3 z-10 hidden md:flex items-center gap-3 bg-[#0B1528]/90 border border-slate-800 rounded-lg px-3 py-1.5 text-[10px] font-mono text-slate-300">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
            Own Ship
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block" />
            Safe Route
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
            Shallow/Reef (&lt;{safetyContourMeters}m)
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-fuchsia-400 inline-block" />
            TSS Lane
          </span>
          <span className="flex items-center gap-1">
            <Navigation className="w-3 h-3 text-amber-400" />
            AIS Target
          </span>
        </div>
      </div>
    </div>
  );
}
