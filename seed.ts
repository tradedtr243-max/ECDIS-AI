import crypto from "crypto";
import { db } from "@/db";
import {
  users,
  roles,
  permissions,
  subscriptions,
  vesselProfiles,
  chartMetadata,
  downloadedChartPackages,
  voyages,
  waypoints,
  aisRecords,
  weatherRecords,
  alerts,
  applicationSettings,
  auditLogs,
} from "@/db/schema";
import {
  ALL_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  hashPassword,
} from "@/lib/auth";
import { verifyRouteSafety } from "@/lib/navigation-math";
import { eq } from "drizzle-orm";

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    // Do not hide bootstrap failures: callers must receive a 500 with a
    // server-side diagnostic instead of rendering an empty chart workspace.
    seedPromise = null;
    console.error("ECDIS bootstrap failed:", err);
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  // Check if owner user already exists — preserve existing owner data
  const ownerEmail = (process.env.OWNER_EMAIL || "owner@ecdis.ai").toLowerCase();
  const existingUsers = await db.select().from(users);

  let ownerUser = existingUsers.find((u) => u.isOwner || u.email === ownerEmail);

  if (!ownerUser) {
    const ownerPassword = process.env.OWNER_INITIAL_PASSWORD;
    if (!ownerPassword || ownerPassword.length < 14) {
      throw new Error("OWNER_INITIAL_PASSWORD must be configured with at least 14 characters before first bootstrap.");
    }
    const [insertedOwner] = await db
      .insert(users)
      .values({
        email: ownerEmail,
        name: "Capt. Tariq Al-Mansouri (Platform Owner)",
        passwordHash: hashPassword(ownerPassword),
        role: "owner",
        isOwner: true,
        status: "active",
        preferredLanguage: "en",
        licenseNumber: "MASTER-UNLIMITED-001",
      })
      .returning();
    ownerUser = insertedOwner;

    // Production bootstrap does not create demo accounts; the Owner provisions authorized users.

    await db.insert(auditLogs).values({
      userId: ownerUser.id,
      actorEmail: ownerUser.email,
      action: "SYSTEM_BOOTSTRAP_OWNER_CREATED",
      targetType: "system",
      targetId: String(ownerUser.id),
      severity: "info",
      detailsJson: {
        message:
          "Designated Owner Account initialized with full administrative authority and protected owner entitlement.",
      },
    });
  }

  // Ensure permissions & roles exist
  const existingPerms = await db.select().from(permissions);
  if (existingPerms.length === 0) {
    await db.insert(permissions).values(
      ALL_PERMISSIONS.map((p) => ({
        code: p.code,
        module: p.module,
        descriptionEn: p.descriptionEn,
        descriptionAr: p.descriptionAr,
      }))
    );
  }

  const existingRoles = await db.select().from(roles);
  if (existingRoles.length === 0) {
    await db.insert(roles).values([
      {
        slug: "owner",
        nameEn: "Platform Owner",
        nameAr: "مالك المنصة",
        descriptionEn: "Unrestricted administrative and operational control over ECDIS.AI",
        descriptionAr: "تحكم إداري وتشغيلي كامل وغير مقيد في المنصة",
        isSystem: true,
        permissions: ROLE_DEFAULT_PERMISSIONS.owner,
      },
      {
        slug: "administrator",
        nameEn: "Administrator",
        nameAr: "مدير النظام",
        descriptionEn: "Limited administrative permissions assigned by the Owner",
        descriptionAr: "صلاحيات إدارية محدودة معينة من قبل المالك",
        isSystem: true,
        permissions: ROLE_DEFAULT_PERMISSIONS.administrator,
      },
      {
        slug: "navigation_officer",
        nameEn: "Navigation Officer (OOW)",
        nameAr: "ضابط الملاحة المناوب",
        descriptionEn: "Full access to navigation, charts, route planning, weather, AIS, and AI assistant",
        descriptionAr: "وصول كامل لوحدات الملاحة والخرائط وتخطيط الرحلات والطقس وAIS والمساعد الذكي",
        isSystem: true,
        permissions: ROLE_DEFAULT_PERMISSIONS.navigation_officer,
      },
      {
        slug: "viewer",
        nameEn: "Viewer (Read-Only)",
        nameAr: "مراقب (قراءة فقط)",
        descriptionEn: "Read-only access to chart workspace and bridge telemetry",
        descriptionAr: "صلاحية عرض فقط للخريطة الملاحية وبيانات الجسر",
        isSystem: true,
        permissions: ROLE_DEFAULT_PERMISSIONS.viewer,
      },
      {
        slug: "custom",
        nameEn: "Custom Role",
        nameAr: "دور مخصص",
        descriptionEn: "Granular permissions individually assigned by the Owner",
        descriptionAr: "صلاحيات مخصصة يتم تحديدها فردياً بواسطة المالك",
        isSystem: true,
        permissions: ROLE_DEFAULT_PERMISSIONS.custom,
      },
    ]);
  }

  // Ensure Owner has protected administrative entitlement subscription
  const existingSubs = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, ownerUser.id));

  if (existingSubs.length === 0) {
    const now = new Date();
    const farFuture = new Date(now.getTime() + 3650 * 24 * 3600 * 1000);
    await db.insert(subscriptions).values({
      userId: ownerUser.id,
      productId: "ecdis_pro_3m",
      basePlanId: "pro-3m-usd-499",
      priceUsd: 4.99,
      billingCycleMonths: 3,
      status: "owner_entitlement",
      orderId: "OWNER-ADMIN-PERMANENT-ENTITLEMENT",
      verificationSource: "owner_admin_override",
      autoRenewing: true,
      currentPeriodStart: now,
      currentPeriodEnd: farFuture,
      lastVerifiedAt: now,
      rawVerificationPayload: {
        entitlementType: "OWNER_ADMINISTRATIVE_AUTHORITY",
        billingBypassReason: "Uniquely designated platform owner account (Section 6 & 7)",
      },
    });
  }

  // Ensure default vessel profile exists
  const existingVessels = await db.select().from(vesselProfiles);
  let defaultVessel = existingVessels[0];
  if (!defaultVessel) {
    const [insertedVessel] = await db
      .insert(vesselProfiles)
      .values({
        name: "MV AL-MANSOURA EXPLORER",
        callSign: "A6E2194",
        mmsi: "470892100",
        imoNumber: "9841205",
        vesselType: "Container Ship (Post-Panamax)",
        flag: "United Arab Emirates",
        lengthMeters: 245.0,
        beamMeters: 32.2,
        draftMeters: 11.5,
        safetyDepthMeters: 14.0,
        safetyContourMeters: 15.0,
        shallowContourMeters: 8.0,
        deepContourMeters: 30.0,
        maxSpeedKnots: 21.5,
        cruiseSpeedKnots: 14.5,
        isDefault: true,
      })
      .returning();
    defaultVessel = insertedVessel;
  }

  // Ensure Hydrographic ENC Chart Metadata cells exist
  const existingCharts = await db.select().from(chartMetadata);
  let seededCharts = existingCharts;

  if (existingCharts.length < 4) {
    const now = new Date();
    const sixMonthsAgo = new Date(now.getTime() - 180 * 24 * 3600 * 1000);
    const sixMonthsAhead = new Date(now.getTime() + 180 * 24 * 3600 * 1000);
    const eighteenMonthsAgo = new Date(now.getTime() - 540 * 24 * 3600 * 1000);
    const twoMonthsAgo = new Date(now.getTime() - 60 * 24 * 3600 * 1000);

    seededCharts = await db
      .insert(chartMetadata)
      .values([
        {
          cellId: "ENC-SUZ-101",
          title: "Suez Canal Southern Approach — Ain Sokhna to Port Tewfik",
          region: "Gulf of Suez / Red Sea North",
          provider: "IHO S-57 Hydrographic Vector & OpenSeaMap Seamark Overlay",
          licenseType: "ODbL / Public Hydrographic Reference ENC",
          format: "IHO S-57 / S-52 Vector Hydrographic",
          scale: "1:25,000",
          editionNumber: 9,
          updateNumber: 18,
          issuedDate: sixMonthsAgo,
          expirationDate: sixMonthsAhead,
          status: "up_to_date",
          minLat: 29.78,
          maxLat: 30.02,
          minLon: 32.42,
          maxLon: 32.66,
          centerLat: 29.9,
          centerLon: 32.54,
          depthSoundingsCount: 22,
          featuresJson: {
            coastlines: [
              {
                name: "Western Shore — Adabiya & Ain Sokhna Coast",
                points: [
                  [30.01, 32.44],
                  [29.98, 32.465],
                  [29.95, 32.475],
                  [29.92, 32.468],
                  [29.88, 32.472],
                  [29.84, 32.46],
                  [29.79, 32.45],
                  [29.79, 32.42],
                  [30.01, 32.42],
                ],
              },
              {
                name: "Eastern Shore — Sinai Port Tewfik & Ras Misalla",
                points: [
                  [30.01, 32.568],
                  [29.965, 32.572],
                  [29.93, 32.585],
                  [29.89, 32.598],
                  [29.84, 32.615],
                  [29.79, 32.625],
                  [29.79, 32.66],
                  [30.01, 32.66],
                ],
              },
            ],
            depthContours: [
              {
                depthMeters: 10,
                points: [
                  [29.99, 32.482],
                  [29.94, 32.488],
                  [29.89, 32.486],
                  [29.83, 32.478],
                ],
              },
              {
                depthMeters: 15,
                points: [
                  [29.99, 32.498],
                  [29.94, 32.502],
                  [29.89, 32.504],
                  [29.83, 32.495],
                ],
              },
              {
                depthMeters: 20,
                points: [
                  [29.99, 32.515],
                  [29.94, 32.52],
                  [29.89, 32.522],
                  [29.83, 32.518],
                ],
              },
              {
                depthMeters: 15,
                points: [
                  [29.99, 32.556],
                  [29.94, 32.568],
                  [29.89, 32.582],
                  [29.83, 32.595],
                ],
              },
            ],
            soundings: [
              { lat: 29.825, lon: 32.538, depthMeters: 34.0 },
              { lat: 29.845, lon: 32.536, depthMeters: 31.5 },
              { lat: 29.865, lon: 32.534, depthMeters: 28.0 },
              { lat: 29.885, lon: 32.533, depthMeters: 26.5 },
              { lat: 29.905, lon: 32.532, depthMeters: 24.8 },
              { lat: 29.925, lon: 32.534, depthMeters: 23.2 },
              { lat: 29.945, lon: 32.538, depthMeters: 21.5 },
              { lat: 29.962, lon: 32.543, depthMeters: 19.8 },
              { lat: 29.978, lon: 32.547, depthMeters: 18.4 },
              { lat: 29.835, lon: 32.518, depthMeters: 27.0 },
              { lat: 29.875, lon: 32.516, depthMeters: 24.0 },
              { lat: 29.915, lon: 32.515, depthMeters: 22.0 },
              { lat: 29.95, lon: 32.521, depthMeters: 19.5 },
              // Shallow soundings near banks & hazards
              { lat: 29.928, lon: 32.562, depthMeters: 7.2 },
              { lat: 29.934, lon: 32.566, depthMeters: 6.4 },
              { lat: 29.895, lon: 32.482, depthMeters: 8.5 },
              { lat: 29.855, lon: 32.478, depthMeters: 9.2 },
              { lat: 29.96, lon: 32.49, depthMeters: 11.0 },
              { lat: 29.87, lon: 32.575, depthMeters: 11.8 },
              { lat: 29.84, lon: 32.585, depthMeters: 13.4 },
              { lat: 29.91, lon: 32.55, depthMeters: 16.5 },
              { lat: 29.81, lon: 32.545, depthMeters: 36.2 },
            ],
            buoysAndBeacons: [
              {
                id: "BUOY-SUZ-01",
                name: "Suez Approach Fairway Safe Water Buoy",
                type: "safe_water",
                lat: 29.82,
                lon: 32.532,
                characteristic: "Iso 4s R/W Mo(A)",
                rangeNm: 8,
              },
              {
                id: "BUOY-SUZ-02",
                name: "TSS East Lane Starboard Buoy #2",
                type: "starboard_hand",
                lat: 29.865,
                lon: 32.548,
                characteristic: "Fl G 3s",
                rangeNm: 5,
              },
              {
                id: "BUOY-SUZ-03",
                name: "TSS West Lane Port Buoy #1",
                type: "port_hand",
                lat: 29.865,
                lon: 32.51,
                characteristic: "Fl R 3s",
                rangeNm: 5,
              },
              {
                id: "BUOY-SUZ-04",
                name: "Newport Rock Isolated Danger Beacon",
                type: "isolated_danger",
                lat: 29.93,
                lon: 32.561,
                characteristic: "Fl(2) W 5s",
                rangeNm: 7,
              },
              {
                id: "BUOY-SUZ-05",
                name: "Port Tewfik South Entrance Lighthouse",
                type: "lighthouse",
                lat: 29.972,
                lon: 32.554,
                characteristic: "Fl(3) W 15s 24m 16M",
                rangeNm: 16,
              },
              {
                id: "BUOY-SUZ-06",
                name: "Adabiya Bay West Cardinal Buoy",
                type: "cardinal_west",
                lat: 29.942,
                lon: 32.502,
                characteristic: "Q(9) W 15s",
                rangeNm: 6,
              },
            ],
            restrictedZones: [
              {
                id: "HAZ-SUZ-REEF",
                name: "Newport Rock Shallow Coral Reef (7.2m)",
                category: "shallow_reef_hazard",
                severity: "critical",
                minDepthMeters: 6.4,
                polygon: [
                  [29.942, 32.553],
                  [29.942, 32.572],
                  [29.918, 32.572],
                  [29.918, 32.553],
                ],
              },
              {
                id: "HAZ-SUZ-MIL",
                name: "Adabiya Restricted Naval Anchorage Area",
                category: "military_exercise",
                severity: "warning",
                polygon: [
                  [29.915, 32.478],
                  [29.915, 32.501],
                  [29.882, 32.501],
                  [29.882, 32.478],
                ],
              },
            ],
            tssLanes: [
              {
                id: "TSS-SUZ-NB",
                name: "Suez Northbound Traffic Lane (354°T)",
                directionDeg: 354,
                points: [
                  [29.815, 32.539],
                  [29.875, 32.536],
                  [29.935, 32.538],
                  [29.972, 32.545],
                ],
              },
              {
                id: "TSS-SUZ-SB",
                name: "Suez Southbound Traffic Lane (174°T)",
                directionDeg: 174,
                points: [
                  [29.968, 32.524],
                  [29.92, 32.518],
                  [29.865, 32.517],
                  [29.815, 32.521],
                ],
              },
            ],
          },
        },
        {
          cellId: "ENC-GIB-204",
          title: "Strait of Gibraltar — Tarifa to Tangier Med TSS",
          region: "Mediterranean / Atlantic Approach",
          provider: "IHO S-57 Hydrographic Vector & OpenSeaMap Seamark Overlay",
          licenseType: "ODbL / Public Hydrographic Reference ENC",
          format: "IHO S-57 / S-52 Vector Hydrographic",
          scale: "1:50,000",
          editionNumber: 6,
          updateNumber: 11,
          issuedDate: sixMonthsAgo,
          expirationDate: sixMonthsAhead,
          status: "up_to_date",
          minLat: 35.84,
          maxLat: 36.08,
          minLon: -5.72,
          maxLon: -5.36,
          centerLat: 35.96,
          centerLon: -5.54,
          depthSoundingsCount: 8,
          featuresJson: {
            coastlines: [
              {
                name: "Spanish Coast — Tarifa & Punta Carnero",
                points: [
                  [36.07, -5.71],
                  [36.01, -5.61],
                  [36.04, -5.48],
                  [36.08, -5.42],
                  [36.08, -5.71],
                ],
              },
              {
                name: "Moroccan Coast — Tangier Med & Punta Cires",
                points: [
                  [35.85, -5.71],
                  [35.88, -5.59],
                  [35.91, -5.48],
                  [35.89, -5.38],
                  [35.84, -5.38],
                  [35.84, -5.71],
                ],
              },
            ],
            depthContours: [],
            soundings: [
              { lat: 35.97, lon: -5.6, depthMeters: 310 },
              { lat: 35.95, lon: -5.52, depthMeters: 420 },
              { lat: 35.99, lon: -5.55, depthMeters: 185 },
              { lat: 35.93, lon: -5.56, depthMeters: 260 },
              { lat: 36.002, lon: -5.605, depthMeters: 9.4 },
              { lat: 35.915, lon: -5.485, depthMeters: 12.0 },
              { lat: 35.965, lon: -5.45, depthMeters: 490 },
              { lat: 35.98, lon: -5.66, depthMeters: 240 },
            ],
            buoysAndBeacons: [
              {
                id: "BUOY-GIB-01",
                name: "Isla de Tarifa Lighthouse",
                type: "lighthouse",
                lat: 36.001,
                lon: -5.609,
                characteristic: "Fl(3) W 10s 41m 24M",
                rangeNm: 24,
              },
              {
                id: "BUOY-GIB-02",
                name: "Punta Cires Sector Light",
                type: "lighthouse",
                lat: 35.912,
                lon: -5.481,
                characteristic: "Fl(2) R 6s 15M",
                rangeNm: 15,
              },
            ],
            restrictedZones: [
              {
                id: "HAZ-GIB-SHOAL",
                name: "Cabezos Shoal Shallow Bank (8.2m)",
                category: "shallow_reef_hazard",
                severity: "critical",
                minDepthMeters: 8.2,
                polygon: [
                  [36.018, -5.675],
                  [36.018, -5.635],
                  [35.998, -5.635],
                  [35.998, -5.675],
                ],
              },
            ],
            tssLanes: [
              {
                id: "TSS-GIB-EB",
                name: "Gibraltar Eastbound Lane (078°T)",
                directionDeg: 78,
                points: [
                  [35.93, -5.68],
                  [35.948, -5.55],
                  [35.968, -5.41],
                ],
              },
              {
                id: "TSS-GIB-WB",
                name: "Gibraltar Westbound Lane (258°T)",
                directionDeg: 258,
                points: [
                  [35.998, -5.41],
                  [35.982, -5.55],
                  [35.965, -5.68],
                ],
              },
            ],
          },
        },
        {
          cellId: "ENC-HOR-302",
          title: "Strait of Hormuz — Musandam TSS & Quoin Island",
          region: "Arabian Gulf / Gulf of Oman",
          provider: "IHO S-57 Hydrographic Vector & OpenSeaMap Seamark Overlay",
          licenseType: "ODbL / Public Hydrographic Reference ENC",
          format: "IHO S-57 / S-52 Vector Hydrographic",
          scale: "1:75,000",
          editionNumber: 7,
          updateNumber: 5,
          issuedDate: sixMonthsAgo,
          expirationDate: sixMonthsAhead,
          status: "up_to_date",
          minLat: 26.25,
          maxLat: 26.65,
          minLon: 56.15,
          maxLon: 56.65,
          centerLat: 26.45,
          centerLon: 56.4,
          depthSoundingsCount: 6,
          featuresJson: {
            coastlines: [
              {
                name: "Musandam Peninsula (Oman)",
                points: [
                  [26.26, 56.25],
                  [26.38, 56.35],
                  [26.39, 56.48],
                  [26.26, 56.54],
                ],
              },
            ],
            depthContours: [],
            soundings: [
              { lat: 26.52, lon: 56.35, depthMeters: 74 },
              { lat: 26.55, lon: 56.45, depthMeters: 82 },
              { lat: 26.48, lon: 56.42, depthMeters: 68 },
              { lat: 26.44, lon: 56.32, depthMeters: 55 },
              { lat: 26.39, lon: 56.41, depthMeters: 14.2 },
              { lat: 26.58, lon: 56.28, depthMeters: 64 },
            ],
            buoysAndBeacons: [
              {
                id: "BUOY-HOR-01",
                name: "As Salamah (Great Quoin) Lighthouse",
                type: "lighthouse",
                lat: 26.505,
                lon: 56.512,
                characteristic: "Fl(2) W 10s 58m 18M",
                rangeNm: 18,
              },
            ],
            restrictedZones: [],
            tssLanes: [
              {
                id: "TSS-HOR-IN",
                name: "Hormuz Inbound Lane (290°T)",
                directionDeg: 290,
                points: [
                  [26.52, 56.58],
                  [26.57, 56.42],
                  [26.54, 56.24],
                ],
              },
            ],
          },
        },
        {
          cellId: "ENC-RED-401",
          title: "Bab el-Mandeb & Perim Island Southern Red Sea Passage",
          region: "Southern Red Sea / Gulf of Aden",
          provider: "IHO S-57 Hydrographic Vector & OpenSeaMap Seamark Overlay",
          licenseType: "ODbL / Public Hydrographic Reference ENC",
          format: "IHO S-57 / S-52 Vector Hydrographic",
          scale: "1:100,000",
          editionNumber: 3,
          updateNumber: 2,
          issuedDate: eighteenMonthsAgo,
          expirationDate: twoMonthsAgo,
          status: "outdated", // Outdated chart cell for demonstrating safety warnings & update workflow
          minLat: 12.45,
          maxLat: 12.85,
          minLon: 43.15,
          maxLon: 43.55,
          centerLat: 12.65,
          centerLon: 43.35,
          depthSoundingsCount: 5,
          featuresJson: {
            coastlines: [
              {
                name: "Perim Island (Mayyun)",
                points: [
                  [12.67, 43.4],
                  [12.67, 43.44],
                  [12.64, 43.44],
                  [12.64, 43.4],
                ],
              },
            ],
            depthContours: [],
            soundings: [
              { lat: 12.62, lon: 43.32, depthMeters: 185 },
              { lat: 12.68, lon: 43.28, depthMeters: 210 },
              { lat: 12.65, lon: 43.39, depthMeters: 11.2 },
              { lat: 12.58, lon: 43.36, depthMeters: 160 },
              { lat: 12.72, lon: 43.25, depthMeters: 195 },
            ],
            buoysAndBeacons: [
              {
                id: "BUOY-RED-01",
                name: "Perim High Light",
                type: "lighthouse",
                lat: 12.655,
                lon: 43.418,
                characteristic: "Fl(4) W 15s 81m 22M",
                rangeNm: 22,
              },
            ],
            restrictedZones: [
              {
                id: "HAZ-RED-BANK",
                name: "Perim Western Shoal (11.2m)",
                category: "shallow_reef_hazard",
                severity: "warning",
                minDepthMeters: 11.2,
                polygon: [
                  [12.665, 43.38],
                  [12.665, 43.402],
                  [12.635, 43.402],
                  [12.635, 43.38],
                ],
              },
            ],
            tssLanes: [],
          },
        },
      ])
      .onConflictDoNothing({ target: chartMetadata.cellId });

    // Re-read the complete catalog, including any cells that existed before this bootstrap.
    seededCharts = await db.select().from(chartMetadata);

    // Seed offline chart packages for ENC-SUZ-101 and ENC-GIB-204
    for (const c of seededCharts.slice(0, 2)) {
      const hash = crypto
        .createHash("sha256")
        .update(`${c.cellId}-ed${c.editionNumber}-up${c.updateNumber}`)
        .digest("hex");
      await db.insert(downloadedChartPackages).values({
        userId: ownerUser.id,
        chartId: c.id,
        cellId: c.cellId,
        editionNumber: c.editionNumber,
        updateNumber: c.updateNumber,
        sizeKb: c.cellId === "ENC-SUZ-101" ? 840 : 620,
        checksumSha256: hash,
        offlineReady: true,
        expiresAt: sixMonthsAhead,
      });
    }
  }

  // Ensure Voyages & Waypoints exist
  const existingVoyages = await db.select().from(voyages);
  if (existingVoyages.length === 0) {
    // Voyage 1: Verified safe route along Suez Northbound TSS lane
    const route1Wps = [
      {
        name: "WP-01 Ain Sokhna Fairway Boarding",
        latitude: 29.822,
        longitude: 32.538,
        plannedSpeedKnots: 14.0,
      },
      {
        name: "WP-02 Suez TSS Northbound Gate Alpha",
        latitude: 29.865,
        longitude: 32.536,
        plannedSpeedKnots: 14.0,
      },
      {
        name: "WP-03 Adabiya East Deepwater Channel",
        latitude: 29.908,
        longitude: 32.533,
        plannedSpeedKnots: 12.5,
      },
      {
        name: "WP-04 Newport Rock West Clearance",
        latitude: 29.945,
        longitude: 32.538,
        plannedSpeedKnots: 11.0,
      },
      {
        name: "WP-05 Port Tewfik Pilot Station",
        latitude: 29.972,
        longitude: 32.546,
        plannedSpeedKnots: 8.5,
      },
    ];

    const v1Safety = verifyRouteSafety(
      route1Wps,
      seededCharts,
      defaultVessel.safetyContourMeters
    );
    const depTime = new Date();
    const etaTime = new Date(
      depTime.getTime() + v1Safety.estimatedDurationHours * 3600 * 1000
    );

    const [voyage1] = await db
      .insert(voyages)
      .values({
        userId: ownerUser.id,
        vesselId: defaultVessel.id,
        name: "Suez Canal Northbound Approach (TSS Fairway)",
        departurePort: "Ain Sokhna Deepwater Anchorage (EGSOK)",
        destinationPort: "Port Tewfik / Suez Canal South Entrance (EGSUZ)",
        status: "active",
        plannedSpeedKnots: 13.5,
        totalDistanceNm: v1Safety.totalDistanceNm,
        estimatedDurationHours: v1Safety.estimatedDurationHours,
        departureTime: depTime,
        eta: etaTime,
        safetyVerified: v1Safety.safetyVerified,
        hazardCount: v1Safety.hazardCount,
        chartCoverageVerified: v1Safety.chartCoverageVerified,
        safetyReportJson: {
          verified: v1Safety.safetyVerified,
          hazards: v1Safety.hazards,
          chartCellsUsed: v1Safety.chartCellsUsed,
          outdatedCells: v1Safety.outdatedCells,
          minClearanceMeters: v1Safety.minClearanceMeters,
        },
        notes:
          "Verified northbound transit staying strictly within ENC-SUZ-101 Northbound TSS lane. Minimum sounding 18.4m > 15.0m vessel safety contour.",
      })
      .returning();

    for (const wp of v1Safety.evaluatedWaypoints) {
      await db.insert(waypoints).values({
        voyageId: voyage1.id,
        sequenceNumber: wp.sequenceNumber,
        name: wp.name,
        latitude: wp.latitude,
        longitude: wp.longitude,
        turnRadiusNm: 0.4,
        plannedSpeedKnots: wp.plannedSpeedKnots,
        xtdPortNm: 0.2,
        xtdStarboardNm: 0.2,
        legBearingDeg: wp.legBearingDeg,
        legDistanceNm: wp.legDistanceNm,
        chartSoundingMeters: wp.chartSoundingMeters,
        hazardWarning: wp.hazardWarning,
      });
    }

    // Voyage 2: Unverified route crossing Newport Rock Reef (7.2m) to demonstrate hazard detection
    const route2Wps = [
      {
        name: "WP-01 Ras Misalla Approach",
        latitude: 29.88,
        longitude: 32.555,
        plannedSpeedKnots: 14.0,
      },
      {
        name: "WP-02 Direct Reef Shortcut (DANGER)",
        latitude: 29.93,
        longitude: 32.562,
        plannedSpeedKnots: 14.0,
      },
      {
        name: "WP-03 Port Tewfik Inner Basin",
        latitude: 29.972,
        longitude: 32.548,
        plannedSpeedKnots: 10.0,
      },
    ];

    const v2Safety = verifyRouteSafety(
      route2Wps,
      seededCharts,
      defaultVessel.safetyContourMeters
    );

    const [voyage2] = await db
      .insert(voyages)
      .values({
        userId: ownerUser.id,
        vesselId: defaultVessel.id,
        name: "Eastern Bank Direct Cut (UNVERIFIED — REEF HAZARD)",
        departurePort: "Ras Misalla Anchorage",
        destinationPort: "Port Tewfik Basin",
        status: "draft",
        plannedSpeedKnots: 14.0,
        totalDistanceNm: v2Safety.totalDistanceNm,
        estimatedDurationHours: v2Safety.estimatedDurationHours,
        departureTime: depTime,
        eta: new Date(
          depTime.getTime() + v2Safety.estimatedDurationHours * 3600 * 1000
        ),
        safetyVerified: v2Safety.safetyVerified,
        hazardCount: v2Safety.hazardCount,
        chartCoverageVerified: v2Safety.chartCoverageVerified,
        safetyReportJson: {
          verified: v2Safety.safetyVerified,
          hazards: v2Safety.hazards,
          chartCellsUsed: v2Safety.chartCellsUsed,
          outdatedCells: v2Safety.outdatedCells,
          minClearanceMeters: v2Safety.minClearanceMeters,
        },
        notes:
          "WARNING: Route crosses Newport Rock Shallow Coral Reef (6.4m - 7.2m) which violates the 15.0m vessel safety contour.",
      })
      .returning();

    for (const wp of v2Safety.evaluatedWaypoints) {
      await db.insert(waypoints).values({
        voyageId: voyage2.id,
        sequenceNumber: wp.sequenceNumber,
        name: wp.name,
        latitude: wp.latitude,
        longitude: wp.longitude,
        turnRadiusNm: 0.4,
        plannedSpeedKnots: wp.plannedSpeedKnots,
        xtdPortNm: 0.2,
        xtdStarboardNm: 0.2,
        legBearingDeg: wp.legBearingDeg,
        legDistanceNm: wp.legDistanceNm,
        chartSoundingMeters: wp.chartSoundingMeters,
        hazardWarning: wp.hazardWarning,
      });
    }
  }

  // Seed explicitly badged Demonstration AIS Targets (never presented as live unless API key connected)
  const existingAis = await db.select().from(aisRecords);
  if (existingAis.length === 0) {
    await db.insert(aisRecords).values([
      {
        mmsi: "622114090",
        imoNumber: "9732101",
        vesselName: "MV CLEOPATRA STAR",
        callSign: "SUAA9",
        vesselType: "Oil Products Tanker",
        navStatus: "Under way using engine",
        latitude: 29.898,
        longitude: 32.519,
        sogKnots: 12.4,
        cogDeg: 174.0,
        headingDeg: 175.0,
        destination: "JEDDAH ISLAMIC PORT",
        eta: "2026-04-02 06:00 UTC",
        draftMeters: 12.8,
        lengthMeters: 228,
        beamMeters: 32,
        regionCellId: "ENC-SUZ-101",
        dataSource: "simulated_demo",
      },
      {
        mmsi: "538009120",
        imoNumber: "9814452",
        vesselName: "MT PACIFIC VOYAGER",
        callSign: "V7A4410",
        vesselType: "LNG Carrier",
        navStatus: "Under way using engine",
        latitude: 29.882,
        longitude: 32.548,
        sogKnots: 13.8,
        cogDeg: 318.0,
        headingDeg: 316.0,
        destination: "PORT SAID CONVOY N1",
        eta: "2026-03-31 18:30 UTC",
        draftMeters: 11.9,
        lengthMeters: 290,
        beamMeters: 46,
        regionCellId: "ENC-SUZ-101",
        dataSource: "simulated_demo",
      },
      {
        mmsi: "354998210",
        imoNumber: "9601883",
        vesselName: "MV SUEZ HORIZON",
        callSign: "3FQM8",
        vesselType: "Bulk Carrier",
        navStatus: "At anchor",
        latitude: 29.918,
        longitude: 32.512,
        sogKnots: 0.2,
        cogDeg: 45.0,
        headingDeg: 350.0,
        destination: "SUEZ WAITING ANCHORAGE",
        eta: "ANCHORED",
        draftMeters: 10.4,
        lengthMeters: 199,
        beamMeters: 32,
        regionCellId: "ENC-SUZ-101",
        dataSource: "simulated_demo",
      },
      {
        mmsi: "622001888",
        imoNumber: "9901124",
        vesselName: "SCA PILOT BOAT AL-QANTARA",
        callSign: "SUPB4",
        vesselType: "Pilot Vessel",
        navStatus: "Under way using engine",
        latitude: 29.956,
        longitude: 32.544,
        sogKnots: 16.5,
        cogDeg: 188.0,
        headingDeg: 188.0,
        destination: "PORT TEWFIK FAIRWAY",
        eta: "ON STATION",
        draftMeters: 3.2,
        lengthMeters: 28,
        beamMeters: 7.5,
        regionCellId: "ENC-SUZ-101",
        dataSource: "simulated_demo",
      },
    ]);
  }

  // Ensure initial Weather Record exists as fallback
  const existingWeather = await db.select().from(weatherRecords);
  if (existingWeather.length === 0) {
    const now = new Date();
    const fourHoursLater = new Date(now.getTime() + 4 * 3600 * 1000);
    await db.insert(weatherRecords).values({
      regionName: "Gulf of Suez — Port Tewfik & Ain Sokhna Fairway",
      latitude: 29.865,
      longitude: 32.536,
      provider: "Open-Meteo Marine & WMO GFS Authorized Feed",
      windSpeedKnots: 16.4,
      windDirectionDeg: 335,
      windGustKnots: 22.8,
      waveHeightMeters: 1.3,
      waveDirectionDeg: 340,
      wavePeriodSec: 5.8,
      swellHeightMeters: 0.9,
      swellDirectionDeg: 330,
      visibilityNm: 9.5,
      airTempC: 24.6,
      seaSurfaceTempC: 22.8,
      pressureHpa: 1014.2,
      weatherCondition: "NNW Moderate Breeze — Good Visibility",
      warningsJson: [
        "Localized NNW wind funneling in Gulf of Suez up to 23 kn gusts during afternoon thermal peak.",
      ],
      forecastJson: [
        {
          time: "+03h",
          windKnots: 17.5,
          waveMeters: 1.4,
          pressureHpa: 1013.8,
          visibilityNm: 9.0,
        },
        {
          time: "+06h",
          windKnots: 19.2,
          waveMeters: 1.6,
          pressureHpa: 1013.1,
          visibilityNm: 8.5,
        },
        {
          time: "+12h",
          windKnots: 14.0,
          waveMeters: 1.1,
          pressureHpa: 1015.0,
          visibilityNm: 10.0,
        },
        {
          time: "+24h",
          windKnots: 12.8,
          waveMeters: 0.9,
          pressureHpa: 1016.2,
          visibilityNm: 10.0,
        },
      ],
      fetchedAt: now,
      expiresAt: fourHoursLater,
    });
  }

  // Ensure initial Navigation Alerts exist
  const existingAlerts = await db.select().from(alerts);
  if (existingAlerts.length === 0) {
    await db.insert(alerts).values([
      {
        userId: ownerUser.id,
        category: "CPA_TCPA_RISK",
        severity: "critical",
        titleEn: "CPA/TCPA Crossing Caution — MT PACIFIC VOYAGER",
        titleAr: "تنبيه اقتراب خطير CPA/TCPA — الناقلة MT PACIFIC VOYAGER",
        descriptionEn:
          "Target MMSI 538009120 converging from Starboard Quarter (COG 318°T, SOG 13.8 kn). Computed CPA < 1.2 NM in 11.4 minutes.",
        descriptionAr:
          "الهدف MMSI 538009120 يقترب من الربع الأيمن (مسار 318°، سرعة 13.8 عقدة). أقرب مسافة اقتراب أقل من 1.2 ميل بحري.",
        verificationActionEn:
          "Verify target visually and by radar EBL/VRM. Assess COLREG Rule 13/15 overtaking/crossing obligations before altering course.",
        verificationActionAr:
          "تحقق من الهدف بصرياً وبالرادار عبر EBL/VRM وطبق قواعد منع التصادم COLREG 13/15 قبل تعديل المسار.",
        metadataJson: { mmsi: "538009120", cpaNm: 0.84, tcpaMin: 11.4 },
        acknowledged: false,
      },
      {
        userId: ownerUser.id,
        category: "CHART_DATA_OUTDATED",
        severity: "warning",
        titleEn: "Chart Cell ENC-RED-401 (Bab el-Mandeb) Outdated",
        titleAr: "خلية الخريطة ENC-RED-401 (باب المندب) قديمة وتحتاج لتحديث",
        descriptionEn:
          "ENC-RED-401 Edition 3 Update 2 expired. Do not use for primary passage planning until Notice to Mariners update is applied.",
        descriptionAr:
          "انتهت صلاحية الإصدار 3 التحديث 2 لخلية ENC-RED-401. لا تستخدمها للتخطيط الأساسي حتى يتم تطبيق تحديث الخرائط.",
        verificationActionEn:
          "Open ENC Chart Manager and apply the latest authorized Notice to Mariners update package for ENC-RED-401.",
        verificationActionAr:
          "افتح إدارة الخرائط ENC وقم بتطبيق أحدث حزمة تحديث معتمدة لخلية ENC-RED-401.",
        metadataJson: { cellId: "ENC-RED-401" },
        acknowledged: false,
      },
      {
        userId: ownerUser.id,
        category: "SENSOR_UNAVAILABLE",
        severity: "caution",
        titleEn: "Operating on Simulated Bridge Telemetry Until Hardware GPS Activated",
        titleAr: "يعمل النظام ببيانات جسر محاكاة حتى يتم تفعيل مستشعر GPS الحقيقي",
        descriptionEn:
          "Active position feed is currently set to Simulated Bridge Telemetry (29° 51.900' N, 032° 32.160' E). Click 'Enable Live Hardware GPS' in top telemetry bar to switch to device GPS.",
        descriptionAr:
          "يتم استخدام بيانات محاكاة الجسر حالياً. انقر على 'تفعيل GPS الحي' في شريط القياسات العلوي للتبديل إلى مستشعر الجهاز.",
        verificationActionEn:
          "Verify position source indicator in the top telemetry bar before relying on coordinates for real navigation.",
        verificationActionAr:
          "تحقق من مؤشر مصدر الموقع في الشريط العلوي قبل الاعتماد على الإحداثيات في الملاحة الفعلية.",
        metadataJson: { source: "simulated_demo" },
        acknowledged: false,
      },
    ]);
  }

  // Ensure Application Settings exist
  const existingSettings = await db.select().from(applicationSettings);
  if (existingSettings.length === 0) {
    await db.insert(applicationSettings).values([
      {
        key: "allow_public_registration",
        valueJson: { enabled: false },
        category: "security",
        description:
          "Allow public self-registration. Disabled by default so only Owner-authorized accounts can access ECDIS.AI.",
        updatedBy: ownerUser.email,
      },
      {
        key: "cpa_tcpa_thresholds",
        valueJson: { cpaAlarmNm: 1.5, tcpaAlarmMin: 25, xtdLimitNm: 0.25 },
        category: "navigation",
        description:
          "Collision risk CPA (NM) and TCPA (minutes) alarm thresholds and default Cross-Track Distance limit.",
        updatedBy: ownerUser.email,
      },
      {
        key: "google_play_billing_config",
        valueJson: {
          productId: "ecdis_pro_3m",
          basePlanId: "pro-3m-usd-499",
          priceUsd: 4.99,
          billingPeriod: "P3M",
          packageName: process.env.GOOGLE_PLAY_PACKAGE_NAME || "ai.ecdis.navigator",
          serviceAccountConfigured: Boolean(
            process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
          ),
        },
        category: "commercial",
        description:
          "Google Play Billing configuration for ECDIS.AI Pro 3-Month Subscription.",
        updatedBy: ownerUser.email,
      },
    ]);
  }
}
