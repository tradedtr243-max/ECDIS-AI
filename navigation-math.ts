import type { HydrographicFeatureSet } from "@/db/schema";

export const EARTH_RADIUS_NM = 3440.065; // Mean Earth radius in Nautical Miles (1 NM = 1852m)
export const METERS_PER_NM = 1852.0;

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function normalizeBearing(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Great-Circle distance between two coordinates in Nautical Miles (NM)
 */
export function calculateDistanceNm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const rLat1 = toRadians(lat1);
  const rLat2 = toRadians(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return Number((EARTH_RADIUS_NM * c).toFixed(3));
}

/**
 * Rhumb-line (loxodrome) distance and constant bearing in Nautical Miles & Degrees True
 */
export function calculateRhumbLine(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distanceNm: number; bearingDeg: number } {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dPhi = phi2 - phi1;
  let dLon = toRadians(lon2 - lon1);

  if (Math.abs(dLon) > Math.PI) {
    dLon = dLon > 0 ? -(2 * Math.PI - dLon) : 2 * Math.PI + dLon;
  }

  const dPsi = Math.log(
    Math.tan(Math.PI / 4 + phi2 / 2) / Math.tan(Math.PI / 4 + phi1 / 2)
  );
  const q = Math.abs(dPsi) > 1e-12 ? dPhi / dPsi : Math.cos(phi1);

  const distRad = Math.sqrt(dPhi * dPhi + q * q * dLon * dLon);
  const bearingRad = Math.atan2(dLon, dPsi);

  return {
    distanceNm: Number((distRad * EARTH_RADIUS_NM).toFixed(3)),
    bearingDeg: Number(normalizeBearing(toDegrees(bearingRad)).toFixed(1)),
  };
}

/**
 * Initial True Bearing (000.0°T - 359.9°T)
 */
export function calculateBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const phi1 = toRadians(lat1);
  const phi2 = toRadians(lat2);
  const dLon = toRadians(lon2 - lon1);

  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  const theta = Math.atan2(y, x);
  return Number(normalizeBearing(toDegrees(theta)).toFixed(1));
}

/**
 * Cross-Track Error (XTE) in Nautical Miles from leg [start -> end] to current vessel position.
 * Positive = Starboard of track, Negative = Port of track.
 */
export function calculateCrossTrackErrorNm(
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
  vesselLat: number,
  vesselLon: number
): { xteNm: number; side: "PORT" | "STBD" | "ON_TRACK"; alongTrackNm: number } {
  const distStartToVessel = calculateDistanceNm(startLat, startLon, vesselLat, vesselLon);
  if (distStartToVessel < 0.001) {
    return { xteNm: 0, side: "ON_TRACK", alongTrackNm: 0 };
  }
  const delta13 = distStartToVessel / EARTH_RADIUS_NM;
  const theta13 = toRadians(calculateBearingDeg(startLat, startLon, vesselLat, vesselLon));
  const theta12 = toRadians(calculateBearingDeg(startLat, startLon, endLat, endLon));

  const dXt = Math.asin(Math.sin(delta13) * Math.sin(theta13 - theta12));
  const xteNm = Number((dXt * EARTH_RADIUS_NM).toFixed(3));
  const dAt = Math.acos(
    Math.min(1, Math.max(-1, Math.cos(delta13) / Math.cos(dXt)))
  );
  const alongTrackNm = Number((dAt * EARTH_RADIUS_NM).toFixed(3));

  return {
    xteNm: Math.abs(xteNm),
    side: Math.abs(xteNm) < 0.005 ? "ON_TRACK" : xteNm > 0 ? "STBD" : "PORT",
    alongTrackNm,
  };
}

/**
 * Calculate Estimated Time of Arrival (ETA) and duration hours
 */
export function calculateEta(
  distanceNm: number,
  speedKnots: number,
  departureTime: Date = new Date()
): { durationHours: number; eta: Date | null; formattedDuration: string } {
  if (speedKnots <= 0 || !Number.isFinite(distanceNm) || distanceNm < 0) {
    return { durationHours: 0, eta: null, formattedDuration: "N/A (Speed 0 kn)" };
  }
  const durationHours = Number((distanceNm / speedKnots).toFixed(2));
  const eta = new Date(departureTime.getTime() + durationHours * 3600 * 1000);
  const wholeHours = Math.floor(durationHours);
  const minutes = Math.round((durationHours - wholeHours) * 60);
  return {
    durationHours,
    eta,
    formattedDuration: `${wholeHours}h ${minutes.toString().padStart(2, "0")}m`,
  };
}

/**
 * Closest Point of Approach (CPA in NM) and Time to CPA (TCPA in minutes)
 * using 2D tangent-plane relative velocity vectors in Nautical Miles & Knots.
 */
export function calculateCpaTcpa(
  ownLat: number,
  ownLon: number,
  ownSogKnots: number,
  ownCogDeg: number,
  targetLat: number,
  targetLon: number,
  targetSogKnots: number,
  targetCogDeg: number,
  cpaAlarmThresholdNm = 1.5,
  tcpaAlarmThresholdMin = 25
): {
  currentRangeNm: number;
  trueBearingDeg: number;
  cpaNm: number;
  tcpaMinutes: number;
  collisionRisk: "critical" | "warning" | "caution" | "none";
} {
  const currentRangeNm = calculateDistanceNm(ownLat, ownLon, targetLat, targetLon);
  const trueBearingDeg = calculateBearingDeg(ownLat, ownLon, targetLat, targetLon);

  // Relative position vector R (Target relative to Own Ship) in NM (East = X, North = Y)
  const meanLatRad = toRadians((ownLat + targetLat) / 2);
  const rx = (targetLon - ownLon) * 60 * Math.cos(meanLatRad);
  const ry = (targetLat - ownLat) * 60;

  // Velocity vectors in Knots (NM/hour)
  const ownCogRad = toRadians(ownCogDeg);
  const targetCogRad = toRadians(targetCogDeg);

  const vOwnX = ownSogKnots * Math.sin(ownCogRad);
  const vOwnY = ownSogKnots * Math.cos(ownCogRad);

  const vTgtX = targetSogKnots * Math.sin(targetCogRad);
  const vTgtY = targetSogKnots * Math.cos(targetCogRad);

  // Relative velocity V_rel = V_target - V_own (NM/hour)
  const vRelX = vTgtX - vOwnX;
  const vRelY = vTgtY - vOwnY;
  const vRelSq = vRelX * vRelX + vRelY * vRelY;

  if (vRelSq < 1e-6) {
    // Parallel same speed
    return {
      currentRangeNm,
      trueBearingDeg,
      cpaNm: currentRangeNm,
      tcpaMinutes: 0,
      collisionRisk: currentRangeNm < cpaAlarmThresholdNm ? "warning" : "none",
    };
  }

  // TCPA in hours = - (R . V_rel) / |V_rel|^2
  const dotProduct = rx * vRelX + ry * vRelY;
  const tcpaHours = -dotProduct / vRelSq;
  const tcpaMinutes = Number((tcpaHours * 60).toFixed(1));

  let cpaNm: number;
  if (tcpaHours <= 0) {
    // Target is already past CPA and diverging
    cpaNm = currentRangeNm;
  } else {
    const cpaX = rx + vRelX * tcpaHours;
    const cpaY = ry + vRelY * tcpaHours;
    cpaNm = Number(Math.sqrt(cpaX * cpaX + cpaY * cpaY).toFixed(2));
  }

  let collisionRisk: "critical" | "warning" | "caution" | "none" = "none";
  if (tcpaMinutes > 0 && tcpaMinutes <= tcpaAlarmThresholdMin) {
    if (cpaNm <= cpaAlarmThresholdNm * 0.5) {
      collisionRisk = "critical";
    } else if (cpaNm <= cpaAlarmThresholdNm) {
      collisionRisk = "warning";
    } else if (cpaNm <= cpaAlarmThresholdNm * 1.6) {
      collisionRisk = "caution";
    }
  } else if (currentRangeNm <= cpaAlarmThresholdNm * 0.5) {
    collisionRisk = "critical";
  }

  return {
    currentRangeNm,
    trueBearingDeg,
    cpaNm,
    tcpaMinutes,
    collisionRisk,
  };
}

/**
 * Point in Polygon check (ray-casting algorithm)
 */
export function isPointInPolygon(
  lat: number,
  lon: number,
  polygon: Array<[number, number]>
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];

    const intersect =
      yi > lon !== yj > lon &&
      lat < ((xj - xi) * (lon - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Line segment intersection check
 */
function ccw(A: [number, number], B: [number, number], C: [number, number]): boolean {
  return (C[1] - A[1]) * (B[0] - A[0]) > (B[1] - A[1]) * (C[0] - A[0]);
}

export function doSegmentsIntersect(
  A: [number, number],
  B: [number, number],
  C: [number, number],
  D: [number, number]
): boolean {
  return ccw(A, C, D) !== ccw(B, C, D) && ccw(A, B, C) !== ccw(A, B, D);
}

/**
 * Validate route waypoints and legs against chart coverage, chart freshness,
 * restricted/danger polygons, and vessel safety contour depth.
 * Strictly obeys Rule 3.C: "Do not describe a route as safe unless the relevant
 * hazards, chart coverage, and data quality have been verified."
 */
export function verifyRouteSafety(
  routeWaypoints: Array<{
    name: string;
    latitude: number;
    longitude: number;
    plannedSpeedKnots?: number;
  }>,
  charts: Array<{
    cellId: string;
    status: string;
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
    featuresJson: HydrographicFeatureSet;
  }>,
  vesselSafetyContourMeters = 15.0
): {
  safetyVerified: boolean;
  chartCoverageVerified: boolean;
  hazardCount: number;
  totalDistanceNm: number;
  estimatedDurationHours: number;
  hazards: string[];
  chartCellsUsed: string[];
  outdatedCells: string[];
  minClearanceMeters: number | null;
  evaluatedWaypoints: Array<{
    sequenceNumber: number;
    name: string;
    latitude: number;
    longitude: number;
    legBearingDeg: number;
    legDistanceNm: number;
    plannedSpeedKnots: number;
    chartSoundingMeters: number | null;
    hazardWarning: string | null;
  }>;
} {
  const hazards: string[] = [];
  const chartCellsUsed = new Set<string>();
  const outdatedCells = new Set<string>();
  let allCovered = routeWaypoints.length >= 2;
  let minClearanceMeters: number | null = null;
  let totalDistanceNm = 0;
  let estimatedDurationHours = 0;

  if (routeWaypoints.length < 2) {
    return {
      safetyVerified: false,
      chartCoverageVerified: false,
      hazardCount: 1,
      totalDistanceNm: 0,
      estimatedDurationHours: 0,
      hazards: ["Route requires at least 2 waypoints (Departure and Destination)."],
      chartCellsUsed: [],
      outdatedCells: [],
      minClearanceMeters: null,
      evaluatedWaypoints: [],
    };
  }

  const evaluatedWaypoints = routeWaypoints.map((wp, idx) => {
    const prev = idx > 0 ? routeWaypoints[idx - 1] : null;
    const legDistanceNm = prev
      ? calculateDistanceNm(prev.latitude, prev.longitude, wp.latitude, wp.longitude)
      : 0;
    const legBearingDeg = prev
      ? calculateBearingDeg(prev.latitude, prev.longitude, wp.latitude, wp.longitude)
      : 0;
    const speed = wp.plannedSpeedKnots && wp.plannedSpeedKnots > 0 ? wp.plannedSpeedKnots : 14.0;

    totalDistanceNm += legDistanceNm;
    if (legDistanceNm > 0) {
      estimatedDurationHours += legDistanceNm / speed;
    }

    // Check which chart cell covers this waypoint
    const coveringCharts = charts.filter(
      (c) =>
        wp.latitude >= c.minLat &&
        wp.latitude <= c.maxLat &&
        wp.longitude >= c.minLon &&
        wp.longitude <= c.maxLon
    );

    const wpWarnings: string[] = [];
    let nearestSounding: number | null = null;

    if (coveringCharts.length === 0) {
      allCovered = false;
      const msg = `WP ${idx + 1} (${wp.name}) lies outside verified ENC chart coverage.`;
      wpWarnings.push(msg);
      hazards.push(msg);
    } else {
      for (const chart of coveringCharts) {
        chartCellsUsed.add(chart.cellId);
        if (chart.status !== "up_to_date") {
          outdatedCells.add(chart.cellId);
          const msg = `Chart cell ${chart.cellId} covering ${wp.name} has status '${chart.status.toUpperCase()}'.`;
          if (!hazards.includes(msg)) hazards.push(msg);
          wpWarnings.push(`Chart ${chart.cellId} outdated`);
        }

        // Find nearest depth sounding within 3.5 NM
        for (const s of chart.featuresJson.soundings || []) {
          const d = calculateDistanceNm(wp.latitude, wp.longitude, s.lat, s.lon);
          if (d <= 3.5) {
            if (nearestSounding === null || s.depthMeters < nearestSounding) {
              nearestSounding = s.depthMeters;
            }
          }
        }

        // Check restricted zones at waypoint or along leg [prev -> wp]
        for (const zone of chart.featuresJson.restrictedZones || []) {
          const insideWp = isPointInPolygon(wp.latitude, wp.longitude, zone.polygon);
          let legIntersects = false;

          if (prev) {
            for (let p = 0; p < zone.polygon.length; p++) {
              const p1 = zone.polygon[p];
              const p2 = zone.polygon[(p + 1) % zone.polygon.length];
              if (
                doSegmentsIntersect(
                  [prev.latitude, prev.longitude],
                  [wp.latitude, wp.longitude],
                  p1,
                  p2
                )
              ) {
                legIntersects = true;
                break;
              }
            }
          }

          if (insideWp || legIntersects) {
            const msg = `${
              insideWp ? `WP ${idx + 1} (${wp.name})` : `Leg WP ${idx} → WP ${idx + 1}`
            } intersects hazard zone '${zone.name}' (${zone.category.replace(/_/g, " ")}).`;
            wpWarnings.push(msg);
            if (!hazards.includes(msg)) hazards.push(msg);
          }
        }
      }
    }

    if (nearestSounding !== null) {
      if (minClearanceMeters === null || nearestSounding < minClearanceMeters) {
        minClearanceMeters = nearestSounding;
      }
      if (nearestSounding < vesselSafetyContourMeters) {
        const msg = `Shallow depth warning near WP ${idx + 1} (${wp.name}): sounding ${nearestSounding}m is shallower than vessel safety contour (${vesselSafetyContourMeters}m).`;
        wpWarnings.push(msg);
        if (!hazards.includes(msg)) hazards.push(msg);
      }
    }

    return {
      sequenceNumber: idx + 1,
      name: wp.name,
      latitude: wp.latitude,
      longitude: wp.longitude,
      legBearingDeg,
      legDistanceNm: Number(legDistanceNm.toFixed(2)),
      plannedSpeedKnots: speed,
      chartSoundingMeters: nearestSounding,
      hazardWarning: wpWarnings.length > 0 ? wpWarnings.join(" | ") : null,
    };
  });

  const safetyVerified =
    allCovered && outdatedCells.size === 0 && hazards.length === 0;

  return {
    safetyVerified,
    chartCoverageVerified: allCovered && outdatedCells.size === 0,
    hazardCount: hazards.length,
    totalDistanceNm: Number(totalDistanceNm.toFixed(2)),
    estimatedDurationHours: Number(estimatedDurationHours.toFixed(2)),
    hazards,
    chartCellsUsed: Array.from(chartCellsUsed),
    outdatedCells: Array.from(outdatedCells),
    minClearanceMeters,
    evaluatedWaypoints,
  };
}

/**
 * Format decimal degrees to Maritime Degrees & Decimal Minutes (DD° MM.MMM' N/S)
 */
export function formatLatDms(lat: number): string {
  if (!Number.isFinite(lat)) return "--° --.---' N";
  const dir = lat >= 0 ? "N" : "S";
  const abs = Math.abs(lat);
  const deg = Math.floor(abs);
  const min = ((abs - deg) * 60).toFixed(3);
  return `${deg.toString().padStart(2, "0")}° ${min.padStart(6, "0")}' ${dir}`;
}

export function formatLonDms(lon: number): string {
  if (!Number.isFinite(lon)) return "---° --.---' E";
  const dir = lon >= 0 ? "E" : "W";
  const abs = Math.abs(lon);
  const deg = Math.floor(abs);
  const min = ((abs - deg) * 60).toFixed(3);
  return `${deg.toString().padStart(3, "0")}° ${min.padStart(6, "0")}' ${dir}`;
}

/**
 * Export Route to GPX 1.1 XML format (standard maritime/GPS exchange format)
 */
export function exportRouteToGpx(
  voyageName: string,
  departure: string,
  destination: string,
  waypoints: Array<{
    sequenceNumber: number;
    name: string;
    latitude: number;
    longitude: number;
    plannedSpeedKnots: number;
  }>
): string {
  const wptsXml = waypoints
    .map(
      (w) =>
        `    <rtept lat="${w.latitude.toFixed(6)}" lon="${w.longitude.toFixed(6)}">
      <name>${escapeXml(w.name)}</name>
      <desc>WP #${w.sequenceNumber} | Planned Speed: ${w.plannedSpeedKnots} kn</desc>
    </rtept>`
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ECDIS.AI Maritime Decision Support Platform" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(voyageName)}</name>
    <desc>Departure: ${escapeXml(departure)} | Destination: ${escapeXml(destination)} | Non-SOLAS Decision Support Route</desc>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <rte>
    <name>${escapeXml(voyageName)}</name>
${wptsXml}
  </rte>
</gpx>`;
}

/**
 * Parse GPX or CSV route text into waypoints
 */
export function parseImportedRouteFile(content: string): Array<{
  name: string;
  latitude: number;
  longitude: number;
  plannedSpeedKnots: number;
}> {
  const trimmed = content.trim();
  const parsed: Array<{
    name: string;
    latitude: number;
    longitude: number;
    plannedSpeedKnots: number;
  }> = [];

  if (trimmed.startsWith("<")) {
    // Parse GPX / RTZ XML tags (<rtept> or <wpt> or <waypoint>)
    const ptRegex =
      /<(?:rtept|wpt|waypoint)[^>]*lat=["']([-0-9.]+)["'][^>]*lon=["']([-0-9.]+)["'][^>]*>([\s\S]*?)<\/(?:rtept|wpt|waypoint)>/gi;
    let match: RegExpExecArray | null;
    let idx = 1;
    while ((match = ptRegex.exec(trimmed)) !== null) {
      const lat = parseFloat(match[1]);
      const lon = parseFloat(match[2]);
      const inner = match[3] || "";
      const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(inner);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        parsed.push({
          name: nameMatch ? nameMatch[1].trim() : `WP-${idx}`,
          latitude: lat,
          longitude: lon,
          plannedSpeedKnots: 14.0,
        });
        idx++;
      }
    }
    return parsed;
  }

  // Parse CSV lines: name,latitude,longitude,speedKnots
  const lines = trimmed.split(/\r?\n/);
  lines.forEach((line, i) => {
    const cols = line.split(",").map((c) => c.trim());
    if (cols.length >= 2) {
      // Check if header row
      const maybeLat = parseFloat(cols.length >= 3 ? cols[1] : cols[0]);
      const maybeLon = parseFloat(cols.length >= 3 ? cols[2] : cols[1]);
      if (
        Number.isFinite(maybeLat) &&
        Number.isFinite(maybeLon) &&
        Math.abs(maybeLat) <= 90 &&
        Math.abs(maybeLon) <= 180
      ) {
        parsed.push({
          name: cols.length >= 3 ? cols[0] || `WP-${i + 1}` : `WP-${i + 1}`,
          latitude: maybeLat,
          longitude: maybeLon,
          plannedSpeedKnots: cols[3] && Number.isFinite(parseFloat(cols[3])) ? parseFloat(cols[3]) : 14.0,
        });
      }
    }
  });

  return parsed;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
