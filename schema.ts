import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").notNull().default("navigation_officer"), // owner | administrator | navigation_officer | viewer | custom
    customPermissions: jsonb("custom_permissions").$type<string[]>().default([]),
    isOwner: boolean("is_owner").notNull().default(false),
    status: text("status").notNull().default("active"), // active | suspended
    preferredLanguage: text("preferred_language").notNull().default("en"), // en | ar
    licenseNumber: text("license_number"),
    vesselId: integer("vessel_id"),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until"),
    lastLoginAt: timestamp("last_login_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("users_email_idx").on(table.email)]
);

export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nameEn: text("name_en").notNull(),
  nameAr: text("name_ar").notNull(),
  descriptionEn: text("description_en").notNull(),
  descriptionAr: text("description_ar").notNull(),
  isSystem: boolean("is_system").notNull().default(true),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const permissions = pgTable("permissions", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  module: text("module").notNull(),
  descriptionEn: text("description_en").notNull(),
  descriptionAr: text("description_ar").notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("sessions_token_idx").on(table.tokenHash)]
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().default("ecdis_pro_3m"),
    basePlanId: text("base_plan_id").notNull().default("pro-3m-usd-499"),
    priceUsd: doublePrecision("price_usd").notNull().default(4.99),
    billingCycleMonths: integer("billing_cycle_months").notNull().default(3),
    status: text("status").notNull().default("pending_verification"), // owner_entitlement | active | expired | cancelled | refunded | pending_verification
    purchaseToken: text("purchase_token"),
    orderId: text("order_id"),
    packageName: text("package_name").default("ai.ecdis.navigator"),
    verificationSource: text("verification_source").notNull().default("none"), // owner_admin_override | google_play_api_verified | google_play_rtdn | pending_google_play_credentials
    autoRenewing: boolean("auto_renewing").notNull().default(false),
    currentPeriodStart: timestamp("current_period_start"),
    currentPeriodEnd: timestamp("current_period_end"),
    lastVerifiedAt: timestamp("last_verified_at"),
    rawVerificationPayload: jsonb("raw_verification_payload").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("subscriptions_user_idx").on(table.userId)]
);

export const vesselProfiles = pgTable("vessel_profiles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  callSign: text("call_sign").notNull(),
  mmsi: text("mmsi").notNull(),
  imoNumber: text("imo_number").notNull(),
  vesselType: text("vessel_type").notNull(),
  flag: text("flag").notNull(),
  lengthMeters: doublePrecision("length_meters").notNull().default(245),
  beamMeters: doublePrecision("beam_meters").notNull().default(32.2),
  draftMeters: doublePrecision("draft_meters").notNull().default(11.5),
  safetyDepthMeters: doublePrecision("safety_depth_meters").notNull().default(14.0),
  safetyContourMeters: doublePrecision("safety_contour_meters").notNull().default(15.0),
  shallowContourMeters: doublePrecision("shallow_contour_meters").notNull().default(8.0),
  deepContourMeters: doublePrecision("deep_contour_meters").notNull().default(30.0),
  maxSpeedKnots: doublePrecision("max_speed_knots").notNull().default(21.5),
  cruiseSpeedKnots: doublePrecision("cruise_speed_knots").notNull().default(14.5),
  isDefault: boolean("is_default").notNull().default(false),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const voyages = pgTable(
  "voyages",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    vesselId: integer("vessel_id"),
    name: text("name").notNull(),
    departurePort: text("departure_port").notNull(),
    destinationPort: text("destination_port").notNull(),
    status: text("status").notNull().default("active"), // draft | active | completed | archived
    plannedSpeedKnots: doublePrecision("planned_speed_knots").notNull().default(14.0),
    totalDistanceNm: doublePrecision("total_distance_nm").notNull().default(0),
    estimatedDurationHours: doublePrecision("estimated_duration_hours").notNull().default(0),
    departureTime: timestamp("departure_time"),
    eta: timestamp("eta"),
    safetyVerified: boolean("safety_verified").notNull().default(false),
    hazardCount: integer("hazard_count").notNull().default(0),
    chartCoverageVerified: boolean("chart_coverage_verified").notNull().default(false),
    safetyReportJson: jsonb("safety_report_json").$type<{
      verified: boolean;
      hazards: string[];
      chartCellsUsed: string[];
      outdatedCells: string[];
      minClearanceMeters: number | null;
    }>(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [index("voyages_user_idx").on(table.userId)]
);

export const waypoints = pgTable(
  "waypoints",
  {
    id: serial("id").primaryKey(),
    voyageId: integer("voyage_id")
      .notNull()
      .references(() => voyages.id, { onDelete: "cascade" }),
    sequenceNumber: integer("sequence_number").notNull(),
    name: text("name").notNull(),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    turnRadiusNm: doublePrecision("turn_radius_nm").notNull().default(0.5),
    plannedSpeedKnots: doublePrecision("planned_speed_knots").notNull().default(14.0),
    xtdPortNm: doublePrecision("xtd_port_nm").notNull().default(0.25),
    xtdStarboardNm: doublePrecision("xtd_starboard_nm").notNull().default(0.25),
    legBearingDeg: doublePrecision("leg_bearing_deg").notNull().default(0),
    legDistanceNm: doublePrecision("leg_distance_nm").notNull().default(0),
    estimatedArrival: timestamp("estimated_arrival"),
    chartSoundingMeters: doublePrecision("chart_sounding_meters"),
    hazardWarning: text("hazard_warning"),
    isLocked: boolean("is_locked").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("waypoints_voyage_idx").on(table.voyageId)]
);

export const gpsRecords = pgTable(
  "gps_records",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    vesselId: integer("vessel_id"),
    source: text("source").notNull().default("hardware_gps"), // hardware_gps | simulated_demo | manual_fix
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    accuracyMeters: doublePrecision("accuracy_meters"),
    sogKnots: doublePrecision("sog_knots"),
    cogDeg: doublePrecision("cog_deg"),
    trueHeadingDeg: doublePrecision("true_heading_deg"),
    magneticHeadingDeg: doublePrecision("magnetic_heading_deg"),
    signalStatus: text("signal_status").notNull().default("valid_3d"), // valid_3d | degraded | simulated | unavailable
    recordedAt: timestamp("recorded_at").defaultNow().notNull(),
  },
  (table) => [index("gps_recorded_idx").on(table.recordedAt)]
);

export interface HydrographicFeatureSet {
  coastlines: Array<{
    name: string;
    points: Array<[number, number]>;
  }>;
  depthContours: Array<{
    depthMeters: number;
    points: Array<[number, number]>;
  }>;
  soundings: Array<{
    lat: number;
    lon: number;
    depthMeters: number;
  }>;
  buoysAndBeacons: Array<{
    id: string;
    name: string;
    type: "port_hand" | "starboard_hand" | "cardinal_north" | "cardinal_south" | "cardinal_east" | "cardinal_west" | "safe_water" | "isolated_danger" | "lighthouse";
    lat: number;
    lon: number;
    characteristic: string;
    rangeNm?: number;
  }>;
  restrictedZones: Array<{
    id: string;
    name: string;
    category: "military_exercise" | "anchorage_prohibited" | "shallow_reef_hazard" | "tss_separation_zone" | "wreck_obstruction";
    severity: "critical" | "warning";
    minDepthMeters?: number;
    polygon: Array<[number, number]>;
  }>;
  tssLanes: Array<{
    id: string;
    name: string;
    directionDeg: number;
    points: Array<[number, number]>;
  }>;
}

export const chartMetadata = pgTable("chart_metadata", {
  id: serial("id").primaryKey(),
  cellId: text("cell_id").notNull().unique(),
  title: text("title").notNull(),
  region: text("region").notNull(),
  provider: text("provider").notNull(),
  licenseType: text("license_type").notNull(),
  format: text("format").notNull().default("IHO S-57 / S-52 Vector Hydrographic"),
  scale: text("scale").notNull().default("1:50,000"),
  editionNumber: integer("edition_number").notNull().default(4),
  updateNumber: integer("update_number").notNull().default(12),
  issuedDate: timestamp("issued_date").notNull(),
  expirationDate: timestamp("expiration_date").notNull(),
  status: text("status").notNull().default("up_to_date"), // up_to_date | update_available | outdated
  minLat: doublePrecision("min_lat").notNull(),
  maxLat: doublePrecision("max_lat").notNull(),
  minLon: doublePrecision("min_lon").notNull(),
  maxLon: doublePrecision("max_lon").notNull(),
  centerLat: doublePrecision("center_lat").notNull(),
  centerLon: doublePrecision("center_lon").notNull(),
  depthSoundingsCount: integer("depth_soundings_count").notNull().default(0),
  featuresJson: jsonb("features_json").$type<HydrographicFeatureSet>().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const downloadedChartPackages = pgTable("downloaded_chart_packages", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  chartId: integer("chart_id")
    .notNull()
    .references(() => chartMetadata.id, { onDelete: "cascade" }),
  cellId: text("cell_id").notNull(),
  editionNumber: integer("edition_number").notNull(),
  updateNumber: integer("update_number").notNull(),
  sizeKb: integer("size_kb").notNull().default(480),
  checksumSha256: text("checksum_sha256").notNull(),
  offlineReady: boolean("offline_ready").notNull().default(true),
  cachedAt: timestamp("cached_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const aisRecords = pgTable("ais_records", {
  id: serial("id").primaryKey(),
  mmsi: text("mmsi").notNull().unique(),
  imoNumber: text("imo_number"),
  vesselName: text("vessel_name").notNull(),
  callSign: text("call_sign"),
  vesselType: text("vessel_type").notNull(),
  navStatus: text("nav_status").notNull().default("Under way using engine"),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  sogKnots: doublePrecision("sog_knots").notNull(),
  cogDeg: doublePrecision("cog_deg").notNull(),
  headingDeg: doublePrecision("heading_deg"),
  destination: text("destination"),
  eta: text("eta"),
  draftMeters: doublePrecision("draft_meters"),
  lengthMeters: doublePrecision("length_meters"),
  beamMeters: doublePrecision("beam_meters"),
  regionCellId: text("region_cell_id").notNull().default("ENC-SUZ-101"),
  dataSource: text("data_source").notNull().default("simulated_demo"), // live_provider | simulated_demo
  lastSignalAt: timestamp("last_signal_at").defaultNow().notNull(),
});

export const weatherRecords = pgTable("weather_records", {
  id: serial("id").primaryKey(),
  regionName: text("region_name").notNull(),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
  provider: text("provider").notNull().default("Open-Meteo Marine & WMO GFS Authorized Feed"),
  windSpeedKnots: doublePrecision("wind_speed_knots").notNull(),
  windDirectionDeg: doublePrecision("wind_direction_deg").notNull(),
  windGustKnots: doublePrecision("wind_gust_knots").notNull(),
  waveHeightMeters: doublePrecision("wave_height_meters").notNull(),
  waveDirectionDeg: doublePrecision("wave_direction_deg").notNull(),
  wavePeriodSec: doublePrecision("wave_period_sec").notNull(),
  swellHeightMeters: doublePrecision("swell_height_meters").notNull(),
  swellDirectionDeg: doublePrecision("swell_direction_deg").notNull(),
  visibilityNm: doublePrecision("visibility_nm").notNull(),
  airTempC: doublePrecision("air_temp_c").notNull(),
  seaSurfaceTempC: doublePrecision("sea_surface_temp_c"),
  pressureHpa: doublePrecision("pressure_hpa").notNull(),
  weatherCondition: text("weather_condition").notNull(),
  warningsJson: jsonb("warnings_json").$type<string[]>().default([]),
  forecastJson: jsonb("forecast_json").$type<
    Array<{
      time: string;
      windKnots: number;
      waveMeters: number;
      pressureHpa: number;
      visibilityNm: number;
    }>
  >(),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const alerts = pgTable(
  "alerts",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    category: text("category").notNull(),
    severity: text("severity").notNull().default("warning"), // critical | warning | caution | info
    titleEn: text("title_en").notNull(),
    titleAr: text("title_ar").notNull(),
    descriptionEn: text("description_en").notNull(),
    descriptionAr: text("description_ar").notNull(),
    verificationActionEn: text("verification_action_en").notNull(),
    verificationActionAr: text("verification_action_ar").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>(),
    acknowledged: boolean("acknowledged").notNull().default(false),
    acknowledgedBy: text("acknowledged_by"),
    acknowledgedAt: timestamp("acknowledged_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("alerts_ack_idx").on(table.acknowledged)]
);

export const aiConversations = pgTable("ai_conversations", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  voyageId: integer("voyage_id"),
  language: text("language").notNull().default("en"),
  category: text("category").notNull().default("general"),
  userMessage: text("user_message").notNull(),
  verifiedFactsJson: jsonb("verified_facts_json").$type<Record<string, unknown>>().notNull(),
  aiAnalysisText: text("ai_analysis_text").notNull(),
  providerUsed: text("provider_used").notNull().default("ECDIS.AI Maritime Knowledge & Rule Engine"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id"),
    actorEmail: text("actor_email").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    ipAddress: text("ip_address"),
    severity: text("severity").notNull().default("info"), // info | warning | critical
    detailsJson: jsonb("details_json").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [index("audit_created_idx").on(table.createdAt)]
);

export const applicationSettings = pgTable("application_settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  valueJson: jsonb("value_json").$type<Record<string, unknown>>().notNull(),
  category: text("category").notNull().default("system"),
  description: text("description").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
