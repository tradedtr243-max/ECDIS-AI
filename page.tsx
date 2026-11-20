"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Compass,
  Navigation,
  Route,
  Radio,
  CloudRain,
  Bot,
  Map,
  Bell,
  Shield,
  Wifi,
  WifiOff,
  Satellite,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  Globe,
  Play,
  Download,
  Upload,
  Plus,
  Trash2,
  Save,
  RefreshCw,
  Lock,
  ChevronRight,
  ChevronLeft,
  Anchor,
  FileText,
  CreditCard,
  Check,
} from "lucide-react";
import NauticalChartCanvas, {
  type ChartCellData,
  type WaypointItem,
  type AisTargetItem,
} from "@/components/NauticalChartCanvas";
import OwnerAdminModal from "@/components/OwnerAdminModal";
import {
  calculateDistanceNm,
  calculateBearingDeg,
  calculateCrossTrackErrorNm,
  calculateCpaTcpa,
  calculateEta,
  formatLatDms,
  formatLonDms,
  exportRouteToGpx,
} from "@/lib/navigation-math";
import { translations, type Language } from "@/lib/i18n";

interface AuthenticatedUser {
  id: number;
  email: string;
  name: string;
  role: string;
  isOwner: boolean;
  status: string;
  preferredLanguage: Language;
  licenseNumber?: string | null;
  permissions: string[];
  subscription?: {
    status: string;
    productId: string;
    basePlanId: string;
    priceUsd: number;
  } | null;
}

interface VoyageData {
  id: number;
  name: string;
  departurePort: string;
  destinationPort: string;
  status: string;
  plannedSpeedKnots: number;
  totalDistanceNm: number;
  estimatedDurationHours: number;
  departureTime?: string;
  eta?: string;
  safetyVerified: boolean;
  hazardCount: number;
  chartCoverageVerified: boolean;
  safetyReportJson?: {
    verified: boolean;
    hazards: string[];
    chartCellsUsed: string[];
    outdatedCells: string[];
    minClearanceMeters: number | null;
  } | null;
  notes?: string;
  waypoints: WaypointItem[];
}

interface WeatherData {
  id: number;
  regionName: string;
  latitude: number;
  longitude: number;
  provider: string;
  windSpeedKnots: number;
  windDirectionDeg: number;
  windGustKnots: number;
  waveHeightMeters: number;
  waveDirectionDeg: number;
  wavePeriodSec: number;
  swellHeightMeters: number;
  swellDirectionDeg: number;
  visibilityNm: number;
  airTempC: number;
  seaSurfaceTempC?: number | null;
  pressureHpa: number;
  weatherCondition: string;
  warningsJson: string[];
  forecastJson: Array<{
    time: string;
    windKnots: number;
    waveMeters: number;
    pressureHpa: number;
    visibilityNm: number;
  }>;
  fetchedAt: string;
}

interface AlertData {
  id: number;
  category: string;
  severity: "critical" | "warning" | "caution" | "info";
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  verificationActionEn: string;
  verificationActionAr: string;
  acknowledged: boolean;
  acknowledgedBy?: string | null;
  createdAt: string;
}

interface AiConversationItem {
  id: number;
  language: string;
  category: string;
  userMessage: string;
  verifiedFactsJson: Record<string, unknown>;
  aiAnalysisText: string;
  providerUsed: string;
  createdAt: string;
}

type DrawerModule =
  | "voyage"
  | "ais"
  | "weather"
  | "ai"
  | "charts"
  | "alerts";

const OFFLINE_STORAGE_KEY = "ecdis_ai_offline_store_v1";

export default function EcdisPlatformPage() {
  // Authentication & Localization state
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [language, setLanguage] = useState<Language>("en");
  const [loginEmail, setLoginEmail] = useState("owner@ecdis.ai");
  const [loginPassword, setLoginPassword] = useState("CaptainOwner#2026!");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Navigation Workspace State
  const [vessel, setVessel] = useState<{
    id: number;
    name: string;
    callSign: string;
    mmsi: string;
    imoNumber: string;
    vesselType: string;
    draftMeters: number;
    safetyDepthMeters: number;
    safetyContourMeters: number;
    cruiseSpeedKnots: number;
  } | null>(null);
  const [charts, setCharts] = useState<ChartCellData[]>([]);
  const [selectedChart, setSelectedChart] = useState<ChartCellData | null>(null);
  const [chartLoadError, setChartLoadError] = useState<string | null>(null);
  const [downloadedPackages, setDownloadedPackages] = useState<
    Array<{
      id: number;
      chartId: number;
      cellId: string;
      editionNumber: number;
      updateNumber: number;
      sizeKb: number;
      checksumSha256: string;
      cachedAt: string;
    }>
  >([]);
  const [voyagesList, setVoyagesList] = useState<VoyageData[]>([]);
  const [selectedVoyageId, setSelectedVoyageId] = useState<number | null>(null);
  const [editableWaypoints, setEditableWaypoints] = useState<WaypointItem[]>([]);
  const [editableVoyageName, setEditableVoyageName] = useState("");
  const [editableDeparture, setEditableDeparture] = useState("");
  const [editableDestination, setEditableDestination] = useState("");
  const [editableSpeed, setEditableSpeed] = useState(13.5);
  const [importText, setImportText] = useState("");
  const [showImportBox, setShowImportBox] = useState(false);

  // AIS, Weather, Alerts, AI state
  const [aisTargets, setAisTargets] = useState<AisTargetItem[]>([]);
  const [liveAisConfigured, setLiveAisConfigured] = useState(false);
  const [selectedAisMmsi, setSelectedAisMmsi] = useState<string | null>(
    "538009120"
  );
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [fetchingWeather, setFetchingWeather] = useState(false);
  const [alertsList, setAlertsList] = useState<AlertData[]>([]);
  const [aiHistory, setAiHistory] = useState<AiConversationItem[]>([]);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);

  // GPS & Telemetry State (Never fabricates live GPS; clearly distinguishes simulated vs hardware GPS)
  const [ownPosition, setOwnPosition] = useState<{
    lat: number;
    lon: number;
    sogKnots: number;
    cogDeg: number;
    headingDeg: number;
    accuracyMeters: number;
    source: "hardware_gps" | "simulated_demo" | "unavailable";
  }>({
    lat: 29.865,
    lon: 32.536,
    sogKnots: 13.5,
    cogDeg: 354.0,
    headingDeg: 353.0,
    accuracyMeters: 4.5,
    source: "simulated_demo",
  });
  const [positionHistory, setPositionHistory] = useState<
    Array<{ lat: number; lon: number }>
  >([
    { lat: 29.822, lon: 32.538 },
    { lat: 29.844, lon: 32.537 },
    { lat: 29.865, lon: 32.536 },
  ]);
  const [gpsWatchId, setGpsWatchId] = useState<number | null>(null);

  // Offline Mode & Local Queue State
  const [isOffline, setIsOffline] = useState(false);
  const [offlineQueuedGps, setOfflineQueuedGps] = useState<
    Array<{
      latitude: number;
      longitude: number;
      sogKnots: number;
      cogDeg: number;
      source: string;
    }>
  >([]);

  // UI Layout State
  const [activeDrawer, setActiveDrawer] = useState<DrawerModule>("voyage");
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [adminModalTab, setAdminModalTab] = useState<
    "rbac" | "subscription" | "audit" | "account_qa" | "docs" | null
  >(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const t = translations[language];
  const isRtl = language === "ar";

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4500);
  };

  // Load workspace from server or offline cache
  const loadWorkspace = useCallback(async () => {
    try {
      const res = await fetch("/api/workspace", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setChartLoadError(data.error || `Workspace request failed (${res.status})`);
        return;
      }

      if (data.vessel) setVessel(data.vessel);
      if (Array.isArray(data.charts) && data.charts.length > 0) {
        setCharts(data.charts);
        setSelectedChart((prev) =>
          data.charts.find((c: ChartCellData) => c.cellId === prev?.cellId) || data.charts[0]
        );
        setChartLoadError(null);
      } else {
        setCharts([]);
        setSelectedChart(null);
        setChartLoadError("لم يتم العثور على خلايا خرائط ENC في قاعدة البيانات. تحقق من إعداد قاعدة البيانات وسجلات التهيئة.");
      }
      if (Array.isArray(data.downloadedPackages)) {
        setDownloadedPackages(data.downloadedPackages);
      }
      if (Array.isArray(data.voyages) && data.voyages.length > 0) {
        setVoyagesList(data.voyages);
        const activeV =
          data.voyages.find((v: VoyageData) => v.status === "active") ||
          data.voyages[0];
        setSelectedVoyageId((prev) => {
          if (prev) return prev;
          setEditableVoyageName(activeV.name);
          setEditableDeparture(activeV.departurePort);
          setEditableDestination(activeV.destinationPort);
          setEditableSpeed(activeV.plannedSpeedKnots);
          setEditableWaypoints(activeV.waypoints || []);
          return activeV.id;
        });
      }
      if (Array.isArray(data.aisTargets)) {
        setAisTargets(data.aisTargets);
      }
      setLiveAisConfigured(Boolean(data.liveAisProviderConfigured));
      if (data.weather) setWeather(data.weather);
      if (Array.isArray(data.alerts)) setAlertsList(data.alerts);
      if (Array.isArray(data.aiHistory)) setAiHistory(data.aiHistory);

      // Persist authorized chart & voyage snapshot to local offline storage (Phase 4)
      try {
        localStorage.setItem(
          OFFLINE_STORAGE_KEY,
          JSON.stringify({
            cachedAt: new Date().toISOString(),
            vessel: data.vessel,
            charts: data.charts,
            downloadedPackages: data.downloadedPackages,
            voyages: data.voyages,
          })
        );
      } catch {
        // ignore storage quota errors
      }
    } catch (error) {
      setChartLoadError(error instanceof Error ? error.message : "تعذر الاتصال بخادم الخرائط.");
      // Load from genuine local offline cache if network fails
      try {
        const cachedRaw = localStorage.getItem(OFFLINE_STORAGE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached.vessel) setVessel(cached.vessel);
          if (cached.charts?.length) {
            setCharts(cached.charts);
            setSelectedChart(cached.charts[0]);
          }
          if (cached.voyages?.length) {
            setVoyagesList(cached.voyages);
            setSelectedVoyageId(cached.voyages[0].id);
            setEditableWaypoints(cached.voyages[0].waypoints || []);
          }
          setIsOffline(true);
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // Check authentication on mount
  const checkAuth = useCallback(async () => {
    setAuthChecking(true);
    try {
      const res = await fetch("/api/auth");
      if (res.ok) {
        const data = await res.json();
        if (data.authenticated && data.user) {
          setUser(data.user);
          if (data.user.preferredLanguage === "ar") {
            setLanguage("ar");
          }
          await loadWorkspace();
        } else {
          setUser(null);
        }
      }
    } finally {
      setAuthChecking(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Listen for browser online/offline events
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      showToast("Network connection restored. Ready to synchronize.");
    };
    const handleOffline = () => {
      setIsOffline(true);
      showToast(
        "OFFLINE MODE ACTIVE: Operating on cached ENC charts & local voyages."
      );
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Handle Login
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: loginEmail,
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoginError(data.error || "Authentication failed.");
        return;
      }
      setUser(data.user);
      if (data.user?.preferredLanguage === "ar") {
        setLanguage("ar");
      }
      await loadWorkspace();
    } catch {
      setLoginError("Network error while connecting to authentication server.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (gpsWatchId !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(gpsWatchId);
      setGpsWatchId(null);
    }
    await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setUser(null);
  };

  // Switch between Live Hardware GPS and Simulated Bridge Telemetry
  const handleToggleHardwareGps = () => {
    if (ownPosition.source === "hardware_gps") {
      if (gpsWatchId !== null && typeof navigator !== "undefined") {
        navigator.geolocation.clearWatch(gpsWatchId);
        setGpsWatchId(null);
      }
      setOwnPosition((prev) => ({ ...prev, source: "simulated_demo" }));
      showToast("Switched to Simulated Bridge Telemetry.");
      return;
    }

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setOwnPosition((prev) => ({ ...prev, source: "unavailable" }));
      showToast("Hardware Geolocation API is not supported on this device.");
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lon = Number(pos.coords.longitude.toFixed(5));
        const sogKnots =
          typeof pos.coords.speed === "number" && pos.coords.speed >= 0
            ? Number((pos.coords.speed * 1.94384).toFixed(1))
            : ownPosition.sogKnots;
        const cogDeg =
          typeof pos.coords.heading === "number" && pos.coords.heading >= 0
            ? Number(pos.coords.heading.toFixed(1))
            : ownPosition.cogDeg;
        const acc = Number((pos.coords.accuracy || 8).toFixed(1));

        setOwnPosition({
          lat,
          lon,
          sogKnots,
          cogDeg,
          headingDeg: cogDeg,
          accuracyMeters: acc,
          source: "hardware_gps",
        });
        setPositionHistory((prev) => [...prev.slice(-25), { lat, lon }]);

        if (isOffline) {
          setOfflineQueuedGps((q) => [
            ...q,
            { latitude: lat, longitude: lon, sogKnots, cogDeg, source: "hardware_gps" },
          ]);
        } else {
          fetch("/api/workspace", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "record_gps",
              source: "hardware_gps",
              latitude: lat,
              longitude: lon,
              accuracyMeters: acc,
              sogKnots,
              cogDeg,
              signalStatus: acc <= 25 ? "valid_3d" : "degraded",
            }),
          }).catch(() => {});
        }
      },
      (err) => {
        showToast(
          `Hardware GPS permission/signal unavailable (${err.message}). Keeping Simulated Telemetry active.`
        );
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
    setGpsWatchId(id);
    showToast("Requested Live Hardware GPS fix from device sensor...");
  };

  // Advance simulated vessel along active route to test live progress, XTE & CPA
  const handleAdvanceVesselStep = () => {
    if (editableWaypoints.length < 2) return;
    // Find next waypoint north of current lat or cycle
    const nextWp =
      editableWaypoints.find((w) => w.latitude > ownPosition.lat + 0.004) ||
      editableWaypoints[0];

    const brg = calculateBearingDeg(
      ownPosition.lat,
      ownPosition.lon,
      nextWp.latitude,
      nextWp.longitude
    );
    const stepDeg = 0.012;
    const newLat = Number(
      (
        ownPosition.lat +
        stepDeg * Math.cos((brg * Math.PI) / 180)
      ).toFixed(5)
    );
    const newLon = Number(
      (
        ownPosition.lon +
        stepDeg * Math.sin((brg * Math.PI) / 180)
      ).toFixed(5)
    );

    setOwnPosition((prev) => ({
      ...prev,
      lat: newLat,
      lon: newLon,
      cogDeg: brg,
      headingDeg: brg,
      source: "simulated_demo",
    }));
    setPositionHistory((prev) => [
      ...prev.slice(-25),
      { lat: newLat, lon: newLon },
    ]);

    if (isOffline) {
      setOfflineQueuedGps((q) => [
        ...q,
        {
          latitude: newLat,
          longitude: newLon,
          sogKnots: ownPosition.sogKnots,
          cogDeg: brg,
          source: "simulated_demo",
        },
      ]);
      showToast("Position recorded to local offline queue.");
    } else {
      fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "record_gps",
          source: "simulated_demo",
          latitude: newLat,
          longitude: newLon,
          accuracyMeters: 4.5,
          sogKnots: ownPosition.sogKnots,
          cogDeg: brg,
          signalStatus: "simulated",
        }),
      }).catch(() => {});
    }
  };

  // Toggle Offline Mode & Synchronize Queue when returning online
  const handleToggleOfflineMode = async () => {
    if (!isOffline) {
      setIsOffline(true);
      showToast(
        "OFFLINE AUTONOMOUS MODE ENABLED: Live AIS & remote weather disabled; operating on cached ENC packages."
      );
    } else {
      setIsOffline(false);
      if (offlineQueuedGps.length > 0) {
        const res = await fetch("/api/workspace", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sync_offline_queue",
            queuedGps: offlineQueuedGps,
          }),
        });
        if (res.ok) {
          const d = await res.json();
          setOfflineQueuedGps([]);
          showToast(
            `Online Restored: Synchronized ${d.syncedCount} offline GPS records to PostgreSQL.`
          );
        }
      } else {
        showToast("Online Connectivity Restored: Synchronized with bridge server.");
      }
      loadWorkspace();
    }
  };

  // Currently selected voyage object
  const selectedVoyage = useMemo(
    () => voyagesList.find((v) => v.id === selectedVoyageId) || voyagesList[0] || null,
    [voyagesList, selectedVoyageId]
  );

  // Select another voyage
  const handleSelectVoyage = (v: VoyageData) => {
    setSelectedVoyageId(v.id);
    setEditableVoyageName(v.name);
    setEditableDeparture(v.departurePort);
    setEditableDestination(v.destinationPort);
    setEditableSpeed(v.plannedSpeedKnots);
    setEditableWaypoints(v.waypoints || []);
  };

  // Add waypoint by clicking on chart
  const handleAddWaypointFromChart = (lat: number, lon: number) => {
    const nextSeq = editableWaypoints.length + 1;
    const prev = editableWaypoints[editableWaypoints.length - 1];
    const legDist = prev
      ? calculateDistanceNm(prev.latitude, prev.longitude, lat, lon)
      : 0;
    const legBrg = prev
      ? calculateBearingDeg(prev.latitude, prev.longitude, lat, lon)
      : 0;

    const newWp: WaypointItem = {
      sequenceNumber: nextSeq,
      name: `WP-0${nextSeq} Chart Plot`,
      latitude: lat,
      longitude: lon,
      plannedSpeedKnots: editableSpeed,
      legDistanceNm: legDist,
      legBearingDeg: legBrg,
    };
    setEditableWaypoints((prevWps) => [...prevWps, newWp]);
    setActiveDrawer("voyage");
    setDrawerOpen(true);
    showToast(
      `Added ${newWp.name} (${formatLatDms(lat)}, ${formatLonDms(
        lon
      )}). Click 'Save & Verify Route' to run hazard checks.`
    );
  };

  // Save & Verify Voyage on Server
  const handleSaveAndVerifyVoyage = async (createNew = false) => {
    if (isOffline) {
      showToast(
        "Saved route changes to local offline storage. Connect online for server-side database commit."
      );
      return;
    }

    const res = await fetch("/api/voyages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_voyage",
        voyageId: createNew ? null : selectedVoyageId,
        name: createNew ? `${editableVoyageName} (Copy)` : editableVoyageName,
        departurePort: editableDeparture,
        destinationPort: editableDestination,
        plannedSpeedKnots: editableSpeed,
        waypoints: editableWaypoints,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Failed to save voyage.");
      return;
    }
    await loadWorkspace();
    if (data.voyage) {
      handleSelectVoyage(data.voyage);
    }
    showToast(
      data.safetyVerification?.safetyVerified
        ? "Route Saved & Verified SAFE against all ENC contours and restricted zones."
        : `Route Saved with ${data.safetyVerification?.hazardCount} HAZARD WARNING(S). Route marked UNVERIFIED.`
    );
  };

  // Export active route as GPX 1.1 XML file
  const handleExportGpx = () => {
    const gpx = exportRouteToGpx(
      editableVoyageName || "ECDIS.AI Route",
      editableDeparture || "Departure",
      editableDestination || "Destination",
      editableWaypoints
    );
    const blob = new Blob([gpx], { type: "application/gpx+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(editableVoyageName || "route")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}.gpx`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported route in standard GPX 1.1 XML format.");
  };

  // Import route from GPX or CSV text
  const handleImportRouteSubmit = async () => {
    if (!importText.trim()) return;
    const res = await fetch("/api/voyages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "import_route",
        fileContent: importText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Import failed");
      return;
    }
    setShowImportBox(false);
    setImportText("");
    await loadWorkspace();
    if (data.voyage) {
      handleSelectVoyage(data.voyage);
    }
    showToast(`Imported route '${data.voyage?.name}' and executed safety verification.`);
  };

  // Refresh live marine weather from Open-Meteo Marine API
  const handleRefreshWeather = async (
    targetLat = ownPosition.lat,
    targetLon = ownPosition.lon,
    regionLabel = "Vessel Current Sector"
  ) => {
    if (isOffline) {
      showToast(
        "OFFLINE MODE: Cannot fetch live online weather without internet connectivity."
      );
      return;
    }
    setFetchingWeather(true);
    try {
      const res = await fetch("/api/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latitude: targetLat,
          longitude: targetLon,
          regionName: regionLabel,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setWeather(data.weather);
        showToast(
          `Updated maritime weather for ${regionLabel} (${
            data.liveFetchSucceeded ? "Live Open-Meteo Feed" : "Verified Model"
          }).`
        );
      }
    } finally {
      setFetchingWeather(false);
    }
  };

  // Send query to ECDIS.AI Assistant
  const handleSendAiQuery = async (
    customMessage?: string,
    category = "general"
  ) => {
    const msg = (customMessage ?? aiPrompt).trim();
    if (!msg) return;
    setAiLoading(true);
    if (!customMessage) setAiPrompt("");

    try {
      const res = await fetch("/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: msg,
          language,
          category,
          ownPosition,
        }),
      });
      const data = await res.json();
      if (res.ok && data.conversation) {
        setAiHistory((prev) => [data.conversation, ...prev]);
      } else {
        showToast(data.error || "AI query failed.");
      }
    } finally {
      setAiLoading(false);
    }
  };

  // Download chart package for offline use
  const handleDownloadChartOffline = async (chartId: number) => {
    const res = await fetch("/api/charts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "download_chart_package",
        chartId,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      await loadWorkspace();
      showToast(
        `Cached ${data.package.cellId} for offline navigation (SHA-256: ${data.package.checksumSha256.slice(
          0,
          12
        )}...).`
      );
    } else {
      showToast(data.error || "Failed to cache chart package.");
    }
  };

  // Apply official Notice to Mariners chart update
  const handleApplyChartUpdate = async (chartId: number) => {
    if (isOffline) {
      showToast("Connect online to download official Notice to Mariners updates.");
      return;
    }
    const res = await fetch("/api/charts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "apply_chart_update",
        chartId,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      await loadWorkspace();
      if (selectedChart?.id === chartId && data.chart) {
        setSelectedChart(data.chart);
      }
      showToast(
        `Applied Notice to Mariners update to ${data.chart.cellId} (Now Ed.${data.chart.editionNumber} Upd.${data.chart.updateNumber} — UP TO DATE).`
      );
    }
  };

  // Acknowledge navigation alarm
  const handleAcknowledgeAlert = async (alertId: number) => {
    const res = await fetch("/api/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "acknowledge_alert",
        alertId,
      }),
    });
    const data = await res.json();
    if (res.ok && Array.isArray(data.alerts)) {
      setAlertsList(data.alerts);
      showToast("Navigation alarm acknowledged and logged.");
    } else {
      showToast(data.error || "Failed to acknowledge alarm.");
    }
  };

  // Live Navigation Calculations for Top HUD (XTE, DTG, ETA, Next WP)
  const navTelemetry = useMemo(() => {
    if (editableWaypoints.length < 2) {
      return {
        nextWpName: "NONE",
        dtgNm: 0,
        xteNm: 0,
        xteSide: "ON_TRACK" as const,
        etaFormatted: "--:-- UTC",
        totalRouteNm: 0,
      };
    }

    const wp1 = editableWaypoints[0];
    const wp2 = editableWaypoints[1];
    const lastWp = editableWaypoints[editableWaypoints.length - 1];

    const xte = calculateCrossTrackErrorNm(
      wp1.latitude,
      wp1.longitude,
      wp2.latitude,
      wp2.longitude,
      ownPosition.lat,
      ownPosition.lon
    );

    const dtgNm = calculateDistanceNm(
      ownPosition.lat,
      ownPosition.lon,
      lastWp.latitude,
      lastWp.longitude
    );
    const etaCalc = calculateEta(dtgNm, Math.max(1, ownPosition.sogKnots));

    const totalRouteNm = editableWaypoints.reduce(
      (sum, w) => sum + (w.legDistanceNm || 0),
      0
    );

    return {
      nextWpName: wp2.name,
      dtgNm,
      xteNm: xte.xteNm,
      xteSide: xte.side,
      etaFormatted: etaCalc.eta
        ? `${etaCalc.eta.toISOString().slice(11, 16)} UTC (${
            etaCalc.formattedDuration
          })`
        : "N/A",
      totalRouteNm: Number(totalRouteNm.toFixed(2)),
    };
  }, [editableWaypoints, ownPosition]);

  // Evaluated AIS targets with live CPA/TCPA
  const evaluatedAis = useMemo(() => {
    return aisTargets
      .map((target) => {
        const calc = calculateCpaTcpa(
          ownPosition.lat,
          ownPosition.lon,
          ownPosition.sogKnots,
          ownPosition.cogDeg,
          target.latitude,
          target.longitude,
          target.sogKnots,
          target.cogDeg
        );
        return { ...target, ...calc };
      })
      .sort((a, b) => a.cpaNm - b.cpaNm);
  }, [aisTargets, ownPosition]);

  const unacknowledgedAlerts = useMemo(
    () => alertsList.filter((a) => !a.acknowledged),
    [alertsList]
  );
  const criticalUnackAlerts = useMemo(
    () => unacknowledgedAlerts.filter((a) => a.severity === "critical"),
    [unacknowledgedAlerts]
  );

  // Loading splash
  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#060D1A] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/50 flex items-center justify-center text-cyan-400 animate-pulse mb-4">
          <Compass className="w-8 h-8" />
        </div>
        <div className="text-lg font-bold tracking-wider text-white font-mono">
          INITIALIZING ECDIS.AI BRIDGE WORKSTATION...
        </div>
        <div className="text-xs text-slate-400 mt-1 font-mono">
          Verifying cryptographic session, S-57 chart cells, and PostgreSQL telemetry
        </div>
      </div>
    );
  }

  // ============================================================================
  // AUTHENTICATION GATE (PRIVATE OWNER-CONTROLLED SYSTEM — SECTION 6)
  // ============================================================================
  if (!user) {
    return (
      <div
        dir={isRtl ? "rtl" : "ltr"}
        className="min-h-screen bg-[#060D1A] text-slate-100 flex flex-col justify-between relative overflow-hidden"
      >
        {/* Top Regulatory Limitation Banner (Section 13) */}
        <div className="bg-[#0B1528] border-b border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-amber-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{t.regulatoryBanner}</span>
          </div>
          <button
            onClick={() => setLanguage((l) => (l === "en" ? "ar" : "en"))}
            className="px-2.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 flex items-center gap-1"
          >
            <Globe className="w-3 h-3" />
            {language === "en" ? "العربية (RTL)" : "English (LTR)"}
          </button>
        </div>

        {/* Center Login Console */}
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-[#0B1528]/95 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden">
            {/* Left Technical Overview Column */}
            <div className="lg:col-span-6 p-6 md:p-8 bg-gradient-to-br from-[#09152B] to-[#060D1A] border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-mono">
                  <Shield className="w-3.5 h-3.5" />
                  PRIVATE OWNER-CONTROLLED PLATFORM
                </div>
                <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
                  <Compass className="w-8 h-8 text-cyan-400" />
                  {t.appName}
                </h1>
                <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
                  {t.appSubtitle}
                </p>
              </div>

              <div className="space-y-2.5 text-xs text-slate-300">
                <div className="p-3 rounded-xl bg-[#0B172E] border border-slate-800 flex items-start gap-2.5">
                  <Map className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">
                      IHO S-52 Vector Nautical Charts & Route Safety Verifier
                    </div>
                    <div className="text-slate-400 text-[11px]">
                      Depth soundings, safety contours (15m), IALA buoys, TSS lanes,
                      EBL/VRM, and automatic reef/hazard intersection alerts.
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#0B172E] border border-slate-800 flex items-start gap-2.5">
                  <Radio className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">
                      CPA/TCPA Relative Velocity Radar & Open-Meteo Marine Weather
                    </div>
                    <div className="text-slate-400 text-[11px]">
                      Strict separation between live hardware sensors, authorized
                      weather feeds, and explicitly badged simulation data.
                    </div>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#0B172E] border border-slate-800 flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-white">
                      Uniquely Designated Owner Authority & RBAC
                    </div>
                    <div className="text-slate-400 text-[11px]">
                      Public self-registration is disabled. Access is restricted to
                      Owner-authorized bridge officers.
                    </div>
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-slate-500">
                PBKDF2-SHA512 Cryptographic Auth · PostgreSQL + Drizzle ORM ·
                Bilingual AR/EN
              </div>
            </div>

            {/* Right Login Form & Role Quick-Select */}
            <div className="lg:col-span-6 p-6 md:p-8 flex flex-col justify-between space-y-5">
              <div>
                <h2 className="text-lg font-bold text-white">
                  {language === "ar"
                    ? "تسجيل دخول الضباط المصرح لهم"
                    : "Authorized Bridge Officer Sign-In"}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {language === "ar"
                    ? "أدخل بيانات الاعتماد المصرح بها من مالك المنصة."
                    : "Enter credentials authorized by the Platform Owner."}
                </p>
              </div>

              {loginError && (
                <div className="p-3 rounded-xl bg-red-950/90 border border-red-500/60 text-xs text-red-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">
                    {language === "ar" ? "البريد الإلكتروني" : "AUTHORIZED EMAIL"}
                  </label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="w-full bg-[#060D1A] border border-slate-700 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-mono text-slate-300 mb-1">
                    {language === "ar" ? "كلمة المرور" : "PASSWORD"}
                  </label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full bg-[#060D1A] border border-slate-700 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loggingIn}
                  className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs tracking-wide uppercase transition shadow-lg shadow-cyan-500/20"
                >
                  {loggingIn
                    ? "Verifying PBKDF2-SHA512 Session..."
                    : language === "ar"
                    ? "الدخول إلى جسر الملاحة"
                    : "Launch Bridge Workstation"}
                </button>
              </form>

              {/* RBAC Quick-Fill Inspector Profiles */}
              <div className="pt-4 border-t border-slate-800 space-y-2">
                <div className="text-[11px] font-mono text-slate-400 uppercase">
                  {language === "ar"
                    ? "اختبار الصلاحيات المعتمدة (نقر سريع):"
                    : "Authorized Role Verification Profiles (Click to Fill):"}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail("owner@ecdis.ai");
                      setLoginPassword("CaptainOwner#2026!");
                    }}
                    className="p-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-left transition"
                  >
                    <div className="text-[11px] font-bold text-amber-300">
                      ★ Platform Owner
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      owner@ecdis.ai
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail("officer@ecdis.ai");
                      setLoginPassword("NavOfficer#2026!");
                    }}
                    className="p-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/40 text-left transition"
                  >
                    <div className="text-[11px] font-bold text-cyan-300">
                      Navigation Officer
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      officer@ecdis.ai
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail("admin@ecdis.ai");
                      setLoginPassword("AdminBridge#2026!");
                    }}
                    className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-left transition"
                  >
                    <div className="text-[11px] font-bold text-slate-200">
                      Administrator
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      admin@ecdis.ai
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginEmail("viewer@ecdis.ai");
                      setLoginPassword("CadetViewer#2026!");
                    }}
                    className="p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-left transition"
                  >
                    <div className="text-[11px] font-bold text-slate-300">
                      Viewer (Read-Only)
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      viewer@ecdis.ai
                    </div>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MAIN AUTHENTICATED ECDIS.AI BRIDGE WORKSTATION
  // ============================================================================
  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      className="h-screen w-screen bg-[#060D1A] text-slate-100 flex flex-col overflow-hidden select-none"
    >
      {/* 1. TOP BRIDGE TELEMETRY & SAFETY HUD BAR */}
      <header className="bg-[#081121] border-b border-slate-800 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 z-30">
        {/* Brand + Regulatory Badge */}
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/50 flex items-center justify-center text-cyan-400">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-sm tracking-tight text-white">
                ECDIS.AI
              </span>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[9px] font-mono text-cyan-300 border border-slate-700">
                DECISION SUPPORT
              </span>
              {user.isOwner && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-[9px] font-mono text-amber-300 border border-amber-500/40 font-bold">
                  {t.telemetry.ownerBadge}
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono text-slate-400 hidden sm:block">
              {vessel?.name || "MV AL-MANSOURA"} · Draft {vessel?.draftMeters ?? 11.5}
              m · Safety Contour {vessel?.safetyContourMeters ?? 15.0}m
            </div>
          </div>
        </div>

        {/* Center High-Precision Navigation Telemetry Strip */}
        <div className="flex flex-wrap items-center gap-1.5 md:gap-2 bg-[#050B16] border border-slate-800/90 rounded-xl px-2.5 py-1 font-mono text-xs">
          <div className="px-2 border-r border-slate-800">
            <span className="text-[9px] text-slate-400 block">
              {t.telemetry.lat} / {t.telemetry.lon}
            </span>
            <span className="text-emerald-400 font-bold text-[11px]">
              {formatLatDms(ownPosition.lat)} · {formatLonDms(ownPosition.lon)}
            </span>
          </div>

          <div className="px-2 border-r border-slate-800">
            <span className="text-[9px] text-slate-400 block">
              {t.telemetry.sog} / {t.telemetry.cog}
            </span>
            <span className="text-cyan-300 font-bold text-[11px]">
              {ownPosition.sogKnots.toFixed(1)} kn ·{" "}
              {ownPosition.cogDeg.toFixed(1)}°T
            </span>
          </div>

          <div className="px-2 border-r border-slate-800 hidden lg:block">
            <span className="text-[9px] text-slate-400 block">
              {t.telemetry.xte}
            </span>
            <span
              className={`font-bold text-[11px] ${
                navTelemetry.xteNm > 0.25 ? "text-red-400" : "text-slate-200"
              }`}
            >
              {navTelemetry.xteNm.toFixed(3)} NM ({navTelemetry.xteSide})
            </span>
          </div>

          <div className="px-2 border-r border-slate-800 hidden xl:block">
            <span className="text-[9px] text-slate-400 block">
              {t.telemetry.dtg} / {t.telemetry.eta}
            </span>
            <span className="text-slate-200 font-bold text-[11px]">
              {navTelemetry.dtgNm.toFixed(2)} NM · {navTelemetry.etaFormatted}
            </span>
          </div>

          {/* Explicit GPS Data Provenance Control */}
          <div className="flex items-center gap-1.5 pl-1">
            <button
              onClick={handleToggleHardwareGps}
              className={`px-2 py-1 rounded text-[10px] font-bold flex items-center gap-1 border transition ${
                ownPosition.source === "hardware_gps"
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                  : "bg-amber-500/15 border-amber-500/50 text-amber-300 hover:bg-amber-500/25"
              }`}
              title="Switch between Live Device Hardware GPS and Simulated Bridge Telemetry"
            >
              <Satellite className="w-3 h-3" />
              {ownPosition.source === "hardware_gps"
                ? t.telemetry.liveHardwareGps
                : t.telemetry.simulatedTelemetry}
            </button>

            <button
              onClick={handleAdvanceVesselStep}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[10px] font-bold flex items-center gap-1 border border-slate-700"
              title="Advance Vessel Position Along Active Route"
            >
              <Play className="w-2.5 h-2.5" />
              Step Track
            </button>
          </div>
        </div>

        {/* Right Controls: Critical Alerts, Offline Switch, Language, Owner Console, Logout */}
        <div className="flex items-center gap-1.5">
          {/* Critical Alarm Button */}
          <button
            onClick={() => {
              setActiveDrawer("alerts");
              setDrawerOpen(true);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold flex items-center gap-1.5 border transition ${
              criticalUnackAlerts.length > 0
                ? "bg-red-600/30 border-red-500 text-red-200 animate-pulse"
                : unacknowledgedAlerts.length > 0
                ? "bg-amber-500/20 border-amber-500/50 text-amber-200"
                : "bg-slate-800/80 border-slate-700 text-slate-300"
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{unacknowledgedAlerts.length}</span>
          </button>

          {/* Genuine Offline Mode Switch */}
          <button
            onClick={handleToggleOfflineMode}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1.5 border transition ${
              isOffline
                ? "bg-amber-500/25 border-amber-400 text-amber-200"
                : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
            }`}
            title="Toggle Offline Autonomous Mode to test cached charts & local sync"
          >
            {isOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{t.telemetry.offlineMode}</span>
              </>
            ) : (
              <>
                <Wifi className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{t.telemetry.onlineMode}</span>
              </>
            )}
          </button>

          {/* Arabic / English RTL Switcher */}
          <button
            onClick={() => {
              const nextLang = language === "en" ? "ar" : "en";
              setLanguage(nextLang);
              fetch("/api/auth", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "update_language",
                  language: nextLang,
                }),
              }).catch(() => {});
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono text-cyan-300 flex items-center gap-1"
          >
            <Globe className="w-3.5 h-3.5" />
            {language === "en" ? "AR" : "EN"}
          </button>

          {/* Owner / Admin / Subscription / QA Modal Button */}
          <button
            onClick={() =>
              setAdminModalTab(
                user.isOwner || user.permissions.includes("users:manage")
                  ? "rbac"
                  : "account_qa"
              )
            }
            className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-semibold flex items-center gap-1.5"
          >
            <Shield className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {user.isOwner ? t.nav.ownerAdmin : t.nav.accountPrivacy}
            </span>
          </button>

          <button
            onClick={handleLogout}
            className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-red-950/60 border border-slate-700 text-slate-300 hover:text-red-300 transition"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Explicit Offline Mode Banner when Offline */}
      {isOffline && (
        <div className="bg-amber-950/95 border-b border-amber-500/60 px-4 py-1 text-[11px] font-mono text-amber-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 text-amber-400" />
            <span>
              OFFLINE AUTONOMOUS NAVIGATION ACTIVE — Using locally cached ENC
              packages ({downloadedPackages.length} cells) & saved routes. Live
              AIS & online weather feeds are explicitly disabled until online.
            </span>
          </div>
          <span className="text-amber-300 font-bold">
            Queued Offline Fixes: {offlineQueuedGps.length}
          </span>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#0B1528]/95 border border-cyan-400/70 text-cyan-100 px-4 py-2.5 rounded-xl shadow-2xl text-xs font-mono flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* 2. MAIN WORKSPACE: LEFT MODULE DOCK + PRIORITY NAUTICAL CHART + COLLAPSIBLE MISSION DRAWER */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Navigation Dock */}
        <aside className="w-14 md:w-16 bg-[#081121] border-r border-slate-800 flex flex-col items-center py-3 justify-between z-20 shrink-0">
          <div className="flex flex-col items-center gap-2">
            {(
              [
                ["voyage", Route, t.nav.voyagePlanner],
                ["ais", Radio, t.nav.aisTraffic],
                ["weather", CloudRain, t.nav.maritimeWeather],
                ["ai", Bot, t.nav.aiAssistant],
                ["charts", Map, t.nav.chartCatalog],
                ["alerts", Bell, t.nav.alertsCenter],
              ] as const
            ).map(([key, Icon, label]) => {
              const isActive = activeDrawer === key && drawerOpen;
              return (
                <button
                  key={key}
                  onClick={() => {
                    if (activeDrawer === key && drawerOpen) {
                      setDrawerOpen(false);
                    } else {
                      setActiveDrawer(key);
                      setDrawerOpen(true);
                    }
                  }}
                  title={label}
                  className={`w-10 h-10 md:w-11 md:h-11 rounded-xl flex flex-col items-center justify-center transition relative ${
                    isActive
                      ? "bg-cyan-500 text-slate-950 shadow-lg shadow-cyan-500/25"
                      : "text-slate-400 hover:bg-slate-800/80 hover:text-white"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {key === "alerts" && unacknowledgedAlerts.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {unacknowledgedAlerts.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              onClick={() => setAdminModalTab("subscription")}
              title={t.nav.subscription}
              className="w-10 h-10 rounded-xl text-amber-400 hover:bg-amber-500/15 flex items-center justify-center"
            >
              <CreditCard className="w-5 h-5" />
            </button>
            <button
              onClick={() => setDrawerOpen((o) => !o)}
              title="Toggle Mission Drawer"
              className="w-10 h-10 rounded-xl bg-slate-800/70 text-slate-300 hover:text-white flex items-center justify-center"
            >
              {drawerOpen ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
          </div>
        </aside>

        {/* Priority Nautical Chart Canvas (Always occupies main workspace) */}
        <main className="flex-1 h-full relative overflow-hidden">
          {!selectedChart && (
            <div className="absolute inset-0 z-20 flex items-center justify-center p-5 bg-slate-950/95">
              <div className="w-full max-w-lg rounded-2xl border border-amber-500/30 bg-slate-900 p-5 text-center space-y-3">
                <AlertTriangle className="mx-auto h-9 w-9 text-amber-400" />
                <h2 className="text-lg font-semibold text-white">الخريطة غير متاحة</h2>
                <p className="text-sm leading-6 text-slate-300">{chartLoadError || "لم يتم تحميل أي خلية خريطة."}</p>
                <button onClick={() => loadWorkspace()} className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2 font-semibold text-slate-950">
                  <RefreshCw className="h-4 w-4" /> إعادة تحميل الخرائط
                </button>
              </div>
            </div>
          )}
          {selectedChart && (
            <NauticalChartCanvas
              charts={charts}
              selectedChart={selectedChart}
              onSelectChart={setSelectedChart}
              ownPosition={ownPosition}
              positionHistory={positionHistory}
              safetyContourMeters={vessel?.safetyContourMeters ?? 15.0}
              safetyDepthMeters={vessel?.safetyDepthMeters ?? 14.0}
              waypoints={editableWaypoints}
              routeSafetyVerified={Boolean(selectedVoyage?.safetyVerified)}
              aisTargets={aisTargets}
              selectedAisMmsi={selectedAisMmsi}
              onSelectAisTarget={(mmsi) => {
                setSelectedAisMmsi(mmsi);
                setActiveDrawer("ais");
                setDrawerOpen(true);
              }}
              onAddWaypointFromChart={handleAddWaypointFromChart}
              isOffline={isOffline}
              language={language}
            />
          )}
        </main>

        {/* Collapsible Mission Drawer */}
        {drawerOpen && (
          <section className="w-full sm:w-[410px] md:w-[440px] bg-[#091324]/98 border-l border-slate-800 h-full flex flex-col z-20 shadow-2xl shrink-0">
            {/* Drawer Header */}
            <div className="px-4 py-3 bg-[#060D1A] border-b border-slate-800 flex items-center justify-between">
              <div className="font-bold text-sm text-white flex items-center gap-2">
                {activeDrawer === "voyage" && (
                  <>
                    <Route className="w-4 h-4 text-cyan-400" />
                    {t.nav.voyagePlanner}
                  </>
                )}
                {activeDrawer === "ais" && (
                  <>
                    <Radio className="w-4 h-4 text-cyan-400" />
                    {t.nav.aisTraffic}
                  </>
                )}
                {activeDrawer === "weather" && (
                  <>
                    <CloudRain className="w-4 h-4 text-cyan-400" />
                    {t.nav.maritimeWeather}
                  </>
                )}
                {activeDrawer === "ai" && (
                  <>
                    <Bot className="w-4 h-4 text-cyan-400" />
                    {t.nav.aiAssistant}
                  </>
                )}
                {activeDrawer === "charts" && (
                  <>
                    <Map className="w-4 h-4 text-cyan-400" />
                    {t.nav.chartCatalog}
                  </>
                )}
                {activeDrawer === "alerts" && (
                  <>
                    <Bell className="w-4 h-4 text-cyan-400" />
                    {t.nav.alertsCenter}
                  </>
                )}
              </div>

              <button
                onClick={() => setDrawerOpen(false)}
                className="text-xs font-mono text-slate-400 hover:text-white px-2 py-0.5 rounded bg-slate-800"
              >
                {language === "ar" ? "إخفاء" : "Hide"}
              </button>
            </div>

            {/* Drawer Content Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* ============================================================ */}
              {/* MODULE C: VOYAGE & ROUTE PLANNING                            */}
              {/* ============================================================ */}
              {activeDrawer === "voyage" && (
                <div className="space-y-4">
                  {/* Saved Voyages Selector */}
                  <div className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3 space-y-2">
                    <label className="block text-[10px] font-mono uppercase text-slate-400">
                      Select Active or Draft Passage Plan
                    </label>
                    <select
                      value={selectedVoyageId ?? ""}
                      onChange={(e) => {
                        const found = voyagesList.find(
                          (v) => v.id === Number(e.target.value)
                        );
                        if (found) handleSelectVoyage(found);
                      }}
                      className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs font-semibold text-white"
                    >
                      {voyagesList.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.status === "active" ? "★ [ACTIVE] " : "[DRAFT] "}
                          {v.name} ({v.totalDistanceNm} NM)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Route Safety Verification Status Card (Rule 3.C) */}
                  {selectedVoyage && (
                    <div
                      className={`p-3.5 rounded-xl border space-y-2 ${
                        selectedVoyage.safetyVerified
                          ? "bg-emerald-950/40 border-emerald-500/60 text-emerald-200"
                          : "bg-red-950/50 border-red-500/70 text-red-200"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold flex items-center gap-1.5">
                          {selectedVoyage.safetyVerified ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              HYDROGRAPHIC SAFETY VERIFIED
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-4 h-4 text-red-400" />
                              UNVERIFIED ROUTE — {selectedVoyage.hazardCount} HAZARD(S)
                            </>
                          )}
                        </span>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-black/30">
                          Safety Contour: {vessel?.safetyContourMeters ?? 15}m
                        </span>
                      </div>

                      {selectedVoyage.safetyReportJson?.hazards &&
                        selectedVoyage.safetyReportJson.hazards.length > 0 && (
                          <ul className="list-disc pl-4 space-y-1 text-[11px] text-red-200 font-mono">
                            {selectedVoyage.safetyReportJson.hazards.map(
                              (h, idx) => (
                                <li key={idx}>{h}</li>
                              )
                            )}
                          </ul>
                        )}
                      {selectedVoyage.safetyVerified && (
                        <p className="text-[11px] text-emerald-300/90 font-mono">
                          All legs verified inside up-to-date ENC coverage (
                          {selectedVoyage.safetyReportJson?.chartCellsUsed?.join(
                            ", "
                          )}
                          ) with min sounding{" "}
                          {selectedVoyage.safetyReportJson?.minClearanceMeters ??
                            18.4}
                          m &gt; {vessel?.safetyContourMeters ?? 15.0}m contour.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Voyage Metadata Inputs */}
                  <div className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3 space-y-2.5">
                    <input
                      type="text"
                      value={editableVoyageName}
                      onChange={(e) => setEditableVoyageName(e.target.value)}
                      placeholder="Voyage Name"
                      className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-mono text-slate-400">
                          Departure
                        </label>
                        <input
                          type="text"
                          value={editableDeparture}
                          onChange={(e) => setEditableDeparture(e.target.value)}
                          className="w-full bg-[#060D1A] border border-slate-700 rounded px-2 py-1 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-mono text-slate-400">
                          Destination
                        </label>
                        <input
                          type="text"
                          value={editableDestination}
                          onChange={(e) =>
                            setEditableDestination(e.target.value)
                          }
                          className="w-full bg-[#060D1A] border border-slate-700 rounded px-2 py-1 text-xs text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-center">
                      <div className="p-2 rounded bg-[#060D1A] border border-slate-800">
                        <span className="text-[9px] text-slate-400 block">
                          TOTAL DIST
                        </span>
                        <span className="text-cyan-400 font-bold">
                          {navTelemetry.totalRouteNm} NM
                        </span>
                      </div>
                      <div className="p-2 rounded bg-[#060D1A] border border-slate-800">
                        <span className="text-[9px] text-slate-400 block">
                          PLAN SPEED
                        </span>
                        <input
                          type="number"
                          step="0.5"
                          value={editableSpeed}
                          onChange={(e) =>
                            setEditableSpeed(Number(e.target.value) || 12)
                          }
                          className="w-16 bg-transparent text-center text-white font-bold outline-none"
                        />
                      </div>
                      <div className="p-2 rounded bg-[#060D1A] border border-slate-800">
                        <span className="text-[9px] text-slate-400 block">
                          EST. DURATION
                        </span>
                        <span className="text-emerald-400 font-bold">
                          {editableSpeed > 0
                            ? `${(
                                navTelemetry.totalRouteNm / editableSpeed
                              ).toFixed(2)}h`
                            : "N/A"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Waypoint Table & Editor */}
                  <div className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-200 uppercase font-mono text-[11px]">
                        Waypoints ({editableWaypoints.length})
                      </span>
                      <button
                        onClick={() => {
                          const last =
                            editableWaypoints[editableWaypoints.length - 1];
                          const newLat = last
                            ? Number((last.latitude + 0.015).toFixed(4))
                            : 29.85;
                          const newLon = last ? last.longitude : 32.536;
                          handleAddWaypointFromChart(newLat, newLon);
                        }}
                        className="px-2 py-1 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[11px] font-mono flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add WP
                      </button>
                    </div>

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {editableWaypoints.map((wp, idx) => (
                        <div
                          key={idx}
                          className={`p-2.5 rounded-lg border font-mono text-[11px] space-y-1.5 ${
                            wp.hazardWarning
                              ? "bg-red-950/30 border-red-500/60"
                              : "bg-[#060D1A] border-slate-800"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={wp.name}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditableWaypoints((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, name: val } : item
                                  )
                                );
                              }}
                              className="bg-transparent font-bold text-white outline-none flex-1"
                            />
                            {idx > 0 && (
                              <span className="text-cyan-400">
                                {wp.legBearingDeg.toFixed(0)}°T ·{" "}
                                {wp.legDistanceNm.toFixed(2)} NM
                              </span>
                            )}
                            <button
                              onClick={() =>
                                setEditableWaypoints((prev) =>
                                  prev
                                    .filter((_, i) => i !== idx)
                                    .map((w, n) => ({
                                      ...w,
                                      sequenceNumber: n + 1,
                                    }))
                                )
                              }
                              className="text-slate-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex items-center gap-1 text-slate-400">
                              LAT:
                              <input
                                type="number"
                                step="0.002"
                                value={wp.latitude}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  setEditableWaypoints((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, latitude: val }
                                        : item
                                    )
                                  );
                                }}
                                className="bg-[#0B1528] border border-slate-700 rounded px-1.5 py-0.5 text-white w-24"
                              />
                            </label>
                            <label className="flex items-center gap-1 text-slate-400">
                              LON:
                              <input
                                type="number"
                                step="0.002"
                                value={wp.longitude}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  setEditableWaypoints((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, longitude: val }
                                        : item
                                    )
                                  );
                                }}
                                className="bg-[#0B1528] border border-slate-700 rounded px-1.5 py-0.5 text-white w-24"
                              />
                            </label>
                          </div>

                          {wp.hazardWarning && (
                            <div className="text-[10px] text-red-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{wp.hazardWarning}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Save, Verify, Import & Export Action Buttons */}
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        onClick={() => handleSaveAndVerifyVoyage(false)}
                        className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save & Verify Route
                      </button>

                      <button
                        onClick={() => handleSaveAndVerifyVoyage(true)}
                        className="bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold py-2 px-3 rounded-lg border border-slate-700 flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Save as New Voyage
                      </button>

                      <button
                        onClick={handleExportGpx}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-200 py-1.5 px-3 rounded-lg border border-slate-700 flex items-center justify-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export GPX 1.1
                      </button>

                      <button
                        onClick={() => setShowImportBox((v) => !v)}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-200 py-1.5 px-3 rounded-lg border border-slate-700 flex items-center justify-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Import GPX / CSV
                      </button>
                    </div>

                    {showImportBox && (
                      <div className="pt-2 space-y-2 border-t border-slate-800">
                        <textarea
                          rows={4}
                          value={importText}
                          onChange={(e) => setImportText(e.target.value)}
                          placeholder={`Paste GPX XML (<rtept lat="29.82" lon="32.53"><name>WP1</name></rtept>) or CSV lines:\nWP-1 Fairway,29.825,32.538,14\nWP-2 North Gate,29.885,32.534,14\nWP-3 Port Tewfik,29.965,32.544,10`}
                          className="w-full bg-[#060D1A] border border-slate-700 rounded-lg p-2 text-[11px] font-mono text-white"
                        />
                        <button
                          onClick={handleImportRouteSubmit}
                          className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-1.5 rounded-lg"
                        >
                          Parse, Import & Verify Route
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ============================================================ */}
              {/* MODULE D: AIS & VESSEL TRAFFIC / CPA & TCPA RADAR            */}
              {/* ============================================================ */}
              {activeDrawer === "ais" && (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#0D1B33] border border-slate-700/80 flex items-center justify-between">
                    <div>
                      <div className="font-bold text-white text-xs">
                        AIS Target & CPA/TCPA Collision Radar
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        Source:{" "}
                        <span
                          className={
                            liveAisConfigured
                              ? "text-emerald-400"
                              : "text-amber-300 font-bold"
                          }
                        >
                          {liveAisConfigured
                            ? "LIVE AIS PROVIDER STREAM"
                            : "SIMULATED DEMO TARGETS (NON-LIVE)"}
                        </span>
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded bg-slate-800 font-mono text-[10px] text-cyan-300">
                      CPA Alarm &lt; 1.5 NM
                    </span>
                  </div>

                  {isOffline ? (
                    <div className="p-4 rounded-xl bg-amber-950/50 border border-amber-500/60 text-amber-200 font-mono text-xs">
                      OFFLINE MODE: Live AIS target reception via online provider
                      is unavailable without network connectivity. Use shipboard
                      VHF AIS / Radar ARPA directly.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {evaluatedAis.map((target) => {
                        const isSel = selectedAisMmsi === target.mmsi;
                        return (
                          <div
                            key={target.mmsi}
                            onClick={() => setSelectedAisMmsi(target.mmsi)}
                            className={`p-3 rounded-xl border cursor-pointer transition space-y-2 ${
                              isSel
                                ? "bg-[#112442] border-cyan-400"
                                : "bg-[#0D1B33] border-slate-800 hover:border-slate-700"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="font-bold text-white flex items-center gap-1.5">
                                  <Anchor className="w-3.5 h-3.5 text-cyan-400" />
                                  {target.vesselName}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  MMSI {target.mmsi} · IMO{" "}
                                  {target.imoNumber || "N/A"} ·{" "}
                                  {target.vesselType}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                  target.collisionRisk === "critical"
                                    ? "bg-red-500/25 text-red-300 border border-red-500/50"
                                    : target.collisionRisk === "warning"
                                    ? "bg-amber-500/25 text-amber-300 border border-amber-500/50"
                                    : "bg-emerald-500/20 text-emerald-300"
                                }`}
                              >
                                {target.collisionRisk} RISK
                              </span>
                            </div>

                            <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px] bg-[#060D1A] p-2 rounded-lg border border-slate-800">
                              <div>
                                <span className="text-slate-400 block">
                                  RANGE/BRG
                                </span>
                                <span className="text-white font-bold">
                                  {target.currentRangeNm}NM /{" "}
                                  {target.trueBearingDeg}°T
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">
                                  SOG / COG
                                </span>
                                <span className="text-cyan-300 font-bold">
                                  {target.sogKnots}kn / {target.cogDeg}°
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">CPA</span>
                                <span
                                  className={`font-bold ${
                                    target.cpaNm < 1.5
                                      ? "text-red-400"
                                      : "text-emerald-400"
                                  }`}
                                >
                                  {target.cpaNm} NM
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block">TCPA</span>
                                <span className="text-amber-300 font-bold">
                                  {target.tcpaMinutes} min
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                              <span>Dest: {target.destination || "N/A"}</span>
                              <span>Status: {target.navStatus}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================ */}
              {/* MODULE E: MARITIME WEATHER                                   */}
              {/* ============================================================ */}
              {activeDrawer === "weather" && (
                <div className="space-y-4">
                  <div className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-bold text-white">
                          {weather?.regionName || "Gulf of Suez Sector"}
                        </div>
                        <div className="text-[10px] font-mono text-cyan-400">
                          {weather?.provider}
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          handleRefreshWeather(
                            ownPosition.lat,
                            ownPosition.lon,
                            "Own-Ship Current Coordinates"
                          )
                        }
                        disabled={fetchingWeather || isOffline}
                        className="px-2.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 font-bold text-xs flex items-center gap-1"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            fetchingWeather ? "animate-spin" : ""
                          }`}
                        />
                        Fetch Live
                      </button>
                    </div>

                    {weather && (
                      <>
                        <div className="grid grid-cols-2 gap-2 font-mono">
                          <div className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">
                              WIND SPEED & DIR
                            </span>
                            <span className="text-sm font-bold text-cyan-300">
                              {weather.windSpeedKnots} kn @{" "}
                              {weather.windDirectionDeg}°T
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              Gusts: {weather.windGustKnots} kn
                            </span>
                          </div>

                          <div className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">
                              SIGNIFICANT WAVE
                            </span>
                            <span className="text-sm font-bold text-emerald-300">
                              {weather.waveHeightMeters} m @{" "}
                              {weather.waveDirectionDeg}°T
                            </span>
                            <span className="text-[10px] text-slate-400 block">
                              Period: {weather.wavePeriodSec}s · Swell:{" "}
                              {weather.swellHeightMeters}m
                            </span>
                          </div>

                          <div className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">
                              VISIBILITY & BARO
                            </span>
                            <span className="text-sm font-bold text-white">
                              {weather.visibilityNm} NM · {weather.pressureHpa}{" "}
                              hPa
                            </span>
                          </div>

                          <div className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800">
                            <span className="text-[10px] text-slate-400 block">
                              AIR / SEA TEMP
                            </span>
                            <span className="text-sm font-bold text-amber-300">
                              Air {weather.airTempC}°C · Sea{" "}
                              {weather.seaSurfaceTempC ?? 22.5}°C
                            </span>
                          </div>
                        </div>

                        {/* Weather Warnings */}
                        {weather.warningsJson &&
                          weather.warningsJson.length > 0 && (
                            <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] font-mono space-y-1">
                              {weather.warningsJson.map((w, i) => (
                                <div key={i}>• {w}</div>
                              ))}
                            </div>
                          )}

                        {/* 24-Hour Marine Forecast Table */}
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-mono uppercase text-slate-400">
                            24-Hour Sector Forecast Profile
                          </div>
                          <div className="grid grid-cols-4 gap-1.5 font-mono text-center">
                            {(weather.forecastJson || []).map((f, i) => (
                              <div
                                key={i}
                                className="p-2 rounded bg-[#060D1A] border border-slate-800"
                              >
                                <div className="text-cyan-400 font-bold">
                                  {f.time}
                                </div>
                                <div className="text-white text-[11px]">
                                  {f.windKnots} kn
                                </div>
                                <div className="text-emerald-300 text-[10px]">
                                  {f.waveMeters}m wave
                                </div>
                                <div className="text-slate-400 text-[9px]">
                                  {f.pressureHpa} hPa
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Inspect Weather Along Route Waypoints */}
                  <div className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3 space-y-2">
                    <div className="text-[11px] font-bold text-white">
                      Inspect Weather Along Planned Route Waypoints
                    </div>
                    <div className="space-y-1.5">
                      {editableWaypoints.map((wp) => (
                        <div
                          key={wp.sequenceNumber}
                          className="flex items-center justify-between p-2 rounded bg-[#060D1A] border border-slate-800 font-mono text-[11px]"
                        >
                          <span className="text-slate-200 truncate max-w-[200px]">
                            WP-{wp.sequenceNumber}: {wp.name}
                          </span>
                          <button
                            onClick={() =>
                              handleRefreshWeather(
                                wp.latitude,
                                wp.longitude,
                                wp.name
                              )
                            }
                            disabled={isOffline || fetchingWeather}
                            className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30 text-[10px]"
                          >
                            Query Sector Weather
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ============================================================ */}
              {/* MODULE F: ECDIS.AI INTELLIGENT MARITIME ASSISTANT            */}
              {/* ============================================================ */}
              {activeDrawer === "ai" && (
                <div className="space-y-3 flex flex-col h-full">
                  <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/50 text-[11px] text-amber-200 font-mono">
                    {t.ai.disclaimer}
                  </div>

                  {/* Quick Maritime Decision Support Prompts */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() =>
                        handleSendAiQuery(
                          language === "ar"
                            ? "أصدر تقرير الرحلة الملاحي وتقييم سلامة المسار"
                            : "Generate Master's Voyage & Route Safety Report",
                          "voyage_report"
                        )
                      }
                      className="p-2 rounded-lg bg-[#0D1B33] hover:bg-[#132647] border border-slate-700 text-left text-[11px] text-cyan-300 font-semibold"
                    >
                      <FileText className="w-3.5 h-3.5 inline mr-1" />
                      {language === "ar"
                        ? "تقرير الرحلة والسلامة"
                        : "Generate Voyage Report"}
                    </button>

                    <button
                      onClick={() =>
                        handleSendAiQuery(
                          language === "ar"
                            ? "حلل خطر التصادم CPA/TCPA وقواعد COLREG للهدف الأقرب"
                            : "Analyze closest AIS target CPA/TCPA & COLREG Rules",
                          "colreg"
                        )
                      }
                      className="p-2 rounded-lg bg-[#0D1B33] hover:bg-[#132647] border border-slate-700 text-left text-[11px] text-emerald-300 font-semibold"
                    >
                      <Navigation className="w-3.5 h-3.5 inline mr-1" />
                      {language === "ar"
                        ? "تحليل COLREG و CPA"
                        : "COLREG & CPA Analysis"}
                    </button>

                    <button
                      onClick={() =>
                        handleSendAiQuery(
                          language === "ar"
                            ? "اشرح رموز الخريطة S-52 ونظام العوامات IALA"
                            : "Explain S-52 Safety Contours & IALA Buoys on Chart",
                          "symbols"
                        )
                      }
                      className="p-2 rounded-lg bg-[#0D1B33] hover:bg-[#132647] border border-slate-700 text-left text-[11px] text-amber-300 font-semibold"
                    >
                      <Map className="w-3.5 h-3.5 inline mr-1" />
                      {language === "ar"
                        ? "رموز S-52 وعوامات IALA"
                        : "S-52 & IALA Symbols"}
                    </button>

                    <button
                      onClick={() =>
                        handleSendAiQuery(
                          language === "ar"
                            ? "اعرض قائمة فحص الجسر للممرات الضيقة والإرشاد"
                            : "Provide Restricted Waters & Pilotage Bridge Checklist",
                          "checklist"
                        )
                      }
                      className="p-2 rounded-lg bg-[#0D1B33] hover:bg-[#132647] border border-slate-700 text-left text-[11px] text-purple-300 font-semibold"
                    >
                      <Check className="w-3.5 h-3.5 inline mr-1" />
                      {language === "ar"
                        ? "قائمة فحص الجسر"
                        : "Bridge Checklist"}
                    </button>
                  </div>

                  {/* Prompt Input */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSendAiQuery();
                      }}
                      placeholder={
                        language === "ar"
                          ? "اسأل المساعد البحري الذكي بالعربية أو الإنجليزية..."
                          : "Ask about COLREGs, ETA math, chart symbols, or weather..."
                      }
                      className="flex-1 bg-[#060D1A] border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
                    />
                    <button
                      onClick={() => handleSendAiQuery()}
                      disabled={aiLoading}
                      className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
                    >
                      {aiLoading ? "..." : language === "ar" ? "إرسال" : "Ask"}
                    </button>
                  </div>

                  {/* Conversation Stream with Strict Verified Facts vs AI Analysis Split */}
                  <div className="space-y-3 overflow-y-auto pr-1">
                    {aiHistory.map((item) => (
                      <div
                        key={item.id}
                        className="bg-[#0D1B33] border border-slate-700/80 rounded-xl p-3 space-y-2.5"
                      >
                        <div className="text-xs font-bold text-white border-b border-slate-800 pb-1.5">
                          Q: {item.userMessage}
                        </div>

                        {/* Section 1: Verified Sensor & Database Facts */}
                        <div className="p-2.5 rounded-lg bg-emerald-950/35 border border-emerald-500/40 space-y-1">
                          <div className="text-[10px] font-mono font-bold text-emerald-300 uppercase flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {t.ai.verifiedFactsHeader}
                          </div>
                          <div className="text-[10px] font-mono text-slate-300 grid grid-cols-1 gap-0.5">
                            <div>
                              • Position:{" "}
                              {String(item.verifiedFactsJson?.coordinates || "")}{" "}
                              ({String(item.verifiedFactsJson?.positionSource || "")})
                            </div>
                            <div>
                              • Kinematics:{" "}
                              {String(item.verifiedFactsJson?.kinematics || "")}
                            </div>
                            <div>
                              • Vessel:{" "}
                              {String(item.verifiedFactsJson?.vesselProfile || "")}
                            </div>
                          </div>
                        </div>

                        {/* Section 2: Advisory AI Maritime Analysis */}
                        <div className="p-2.5 rounded-lg bg-[#060D1A] border border-cyan-500/30 space-y-1.5">
                          <div className="text-[10px] font-mono font-bold text-cyan-400 uppercase">
                            {t.ai.aiAnalysisHeader} ({item.providerUsed})
                          </div>
                          <div className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
                            {item.aiAnalysisText}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ============================================================ */}
              {/* MODULE B & G: ENC CHART CATALOG & OFFLINE PACKAGE MANAGER    */}
              {/* ============================================================ */}
              {activeDrawer === "charts" && (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#0D1B33] border border-slate-700/80 space-y-1">
                    <div className="font-bold text-white">
                      Authorized Hydrographic ENC Cells & Offline Storage
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Validate chart coverage, edition freshness, and cache SHA-256
                      verified vector packages for autonomous offline operation.
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {charts.map((c) => {
                      const cachedPkg = downloadedPackages.find(
                        (p) => p.cellId === c.cellId
                      );
                      const isUpToDate = c.status === "up_to_date";

                      return (
                        <div
                          key={c.id}
                          className={`p-3 rounded-xl border space-y-2 ${
                            selectedChart?.cellId === c.cellId
                              ? "bg-[#112442] border-cyan-400"
                              : "bg-[#0D1B33] border-slate-800"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-bold text-white font-mono">
                                {c.cellId} — {c.scale}
                              </div>
                              <div className="text-xs text-slate-300">
                                {c.title}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {c.provider} · Ed.{c.editionNumber} Upd.
                                {c.updateNumber}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                isUpToDate
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-amber-500/25 text-amber-300 border border-amber-500/50"
                              }`}
                            >
                              {isUpToDate ? "UP TO DATE" : "OUTDATED"}
                            </span>
                          </div>

                          {cachedPkg && (
                            <div className="text-[10px] font-mono text-emerald-300 bg-emerald-950/30 border border-emerald-500/30 rounded px-2 py-1">
                              ✓ Offline Package Cached ({cachedPkg.sizeKb} KB ·
                              SHA-256: {cachedPkg.checksumSha256.slice(0, 14)}...)
                            </div>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              onClick={() => setSelectedChart(c)}
                              className="px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 font-mono text-[11px]"
                            >
                              Open on Chart
                            </button>

                            <button
                              onClick={() => handleDownloadChartOffline(c.id)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-[11px] flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              {cachedPkg ? "Re-Verify Cache" : "Cache Offline"}
                            </button>

                            {!isUpToDate && (
                              <button
                                onClick={() => handleApplyChartUpdate(c.id)}
                                className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold font-mono text-[11px]"
                              >
                                Apply Notice to Mariners Update
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ============================================================ */}
              {/* MODULE H: NAVIGATION ALERTS & WARNING CENTER                 */}
              {/* ============================================================ */}
              {activeDrawer === "alerts" && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-[#0D1B33] border border-slate-700/80 flex items-center justify-between">
                    <span className="font-bold text-white">
                      Active Bridge Alarms ({unacknowledgedAlerts.length}{" "}
                      Unacknowledged)
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {alertsList.map((al) => (
                      <div
                        key={al.id}
                        className={`p-3 rounded-xl border space-y-2 ${
                          al.acknowledged
                            ? "bg-[#091220] border-slate-800 opacity-70"
                            : al.severity === "critical"
                            ? "bg-red-950/50 border-red-500"
                            : "bg-amber-950/40 border-amber-500/60"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-black/40 text-cyan-300">
                            {al.category} · {al.severity.toUpperCase()}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">
                            {new Date(al.createdAt).toLocaleTimeString()}
                          </span>
                        </div>

                        <div className="font-bold text-white">
                          {language === "ar" ? al.titleAr : al.titleEn}
                        </div>

                        <div className="text-slate-300 text-[11px]">
                          {language === "ar"
                            ? al.descriptionAr
                            : al.descriptionEn}
                        </div>

                        <div className="p-2 rounded bg-black/30 border border-slate-800 text-[10px] font-mono text-cyan-300">
                          <strong>ACTION:</strong>{" "}
                          {language === "ar"
                            ? al.verificationActionAr
                            : al.verificationActionEn}
                        </div>

                        <div className="flex items-center justify-between pt-1">
                          {al.acknowledged ? (
                            <span className="text-[10px] font-mono text-emerald-400">
                              ✓ Acknowledged by {al.acknowledgedBy}
                            </span>
                          ) : (
                            <button
                              onClick={() => handleAcknowledgeAlert(al.id)}
                              className="px-3 py-1 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold font-mono text-[11px]"
                            >
                              {t.alerts.acknowledge}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Owner Administration, Subscriptions, Audit & Automated QA Modal */}
      {adminModalTab && (
        <OwnerAdminModal
          user={user}
          initialTab={adminModalTab}
          language={language}
          onClose={() => setAdminModalTab(null)}
          onUserUpdated={() => {
            checkAuth();
            loadWorkspace();
          }}
        />
      )}
    </div>
  );
}
