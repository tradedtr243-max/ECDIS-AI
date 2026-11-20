import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  vesselProfiles,
  chartMetadata,
  downloadedChartPackages,
  voyages,
  waypoints,
  aisRecords,
  weatherRecords,
  alerts,
  gpsRecords,
  aiConversations,
  applicationSettings,
} from "@/db/schema";
import { getAuthenticatedUser, hasPermission, recordAuditLog } from "@/lib/auth";
import { ensureSeeded } from "@/lib/seed";
import { asc, desc, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized. Sign in with an authorized account." },
        { status: 401 }
      );
    }
    await ensureSeeded();

    const [
      vessels,
      charts,
      packages,
      allVoyages,
      allWaypoints,
      aisList,
      weatherList,
      alertList,
      gpsList,
      aiList,
      settingsList,
    ] = await Promise.all([
      db.select().from(vesselProfiles),
      db.select().from(chartMetadata).orderBy(asc(chartMetadata.id)),
      db.select().from(downloadedChartPackages),
      db.select().from(voyages).orderBy(desc(voyages.updatedAt)),
      db.select().from(waypoints).orderBy(asc(waypoints.sequenceNumber)),
      db.select().from(aisRecords),
      db.select().from(weatherRecords).orderBy(desc(weatherRecords.fetchedAt)).limit(5),
      db.select().from(alerts).orderBy(desc(alerts.createdAt)).limit(30),
      db.select().from(gpsRecords).orderBy(desc(gpsRecords.recordedAt)).limit(40),
      db
        .select()
        .from(aiConversations)
        .where(eq(aiConversations.userId, user.id))
        .orderBy(desc(aiConversations.createdAt))
        .limit(20),
      db.select().from(applicationSettings),
    ]);

    const voyagesWithWaypoints = allVoyages.map((v) => ({
      ...v,
      waypoints: allWaypoints.filter((w) => w.voyageId === v.id),
    }));

    return NextResponse.json({
      vessel: vessels[0] || null,
      charts,
      chartCount: charts.length,
      chartDataStatus: charts.length > 0 ? "available" : "empty",
      downloadedPackages: packages,
      voyages: voyagesWithWaypoints,
      aisTargets: aisList,
      liveAisProviderConfigured: Boolean(
        process.env.AISSTREAM_API_KEY || process.env.MARINETRAFFIC_API_KEY
      ),
      weather: weatherList[0] || null,
      weatherHistory: weatherList,
      alerts: alertList,
      gpsHistory: gpsList,
      aiHistory: aiList,
      settings: settingsList,
    });
  } catch (err) {
    console.error("Workspace GET error:", err);
    return NextResponse.json(
      { error: "Failed to initialize or load the navigation workspace. Check DATABASE_URL, database migrations, and server logs." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    await ensureSeeded();

    const body = await req.json();
    const action = body.action as string;

    if (action === "record_gps") {
      const lat = Number(body.latitude);
      const lon = Number(body.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return NextResponse.json(
          { error: "Invalid GPS coordinates" },
          { status: 400 }
        );
      }

      const [inserted] = await db
        .insert(gpsRecords)
        .values({
          userId: user.id,
          source: String(body.source || "hardware_gps"),
          latitude: lat,
          longitude: lon,
          accuracyMeters: Number.isFinite(Number(body.accuracyMeters))
            ? Number(body.accuracyMeters)
            : null,
          sogKnots: Number.isFinite(Number(body.sogKnots))
            ? Number(body.sogKnots)
            : null,
          cogDeg: Number.isFinite(Number(body.cogDeg))
            ? Number(body.cogDeg)
            : null,
          trueHeadingDeg: Number.isFinite(Number(body.trueHeadingDeg))
            ? Number(body.trueHeadingDeg)
            : null,
          signalStatus: String(body.signalStatus || "valid_3d"),
        })
        .returning();

      return NextResponse.json({ ok: true, gpsRecord: inserted });
    }

    if (action === "update_vessel_profile") {
      if (!hasPermission(user, "voyage:manage")) {
        return NextResponse.json(
          { error: "Insufficient permissions to modify vessel parameters." },
          { status: 403 }
        );
      }

      const vesselId = Number(body.vesselId);
      const draftMeters = Number(body.draftMeters) || 11.5;
      const safetyDepthMeters = Number(body.safetyDepthMeters) || 14.0;
      const safetyContourMeters = Number(body.safetyContourMeters) || 15.0;
      const cruiseSpeedKnots = Number(body.cruiseSpeedKnots) || 14.5;

      const [updated] = await db
        .update(vesselProfiles)
        .set({
          name: String(body.name || "MV AL-MANSOURA EXPLORER"),
          draftMeters,
          safetyDepthMeters,
          safetyContourMeters,
          cruiseSpeedKnots,
          updatedAt: new Date(),
        })
        .where(eq(vesselProfiles.id, vesselId))
        .returning();

      await recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        action: "VESSEL_SAFETY_CONTOUR_UPDATED",
        targetType: "vessel",
        targetId: String(vesselId),
        details: { draftMeters, safetyDepthMeters, safetyContourMeters },
      });

      return NextResponse.json({ ok: true, vessel: updated });
    }

    if (action === "sync_offline_queue") {
      const queuedGps = Array.isArray(body.queuedGps) ? body.queuedGps : [];
      let syncedCount = 0;
      for (const item of queuedGps.slice(0, 25)) {
        const lat = Number(item.latitude);
        const lon = Number(item.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          await db.insert(gpsRecords).values({
            userId: user.id,
            source: String(item.source || "offline_cached_gps"),
            latitude: lat,
            longitude: lon,
            accuracyMeters: Number(item.accuracyMeters) || 12,
            sogKnots: Number(item.sogKnots) || 0,
            cogDeg: Number(item.cogDeg) || 0,
            signalStatus: "valid_3d",
          });
          syncedCount++;
        }
      }

      await recordAuditLog({
        userId: user.id,
        actorEmail: user.email,
        action: "OFFLINE_NAVIGATION_LOGS_SYNCED",
        targetType: "sync",
        details: { syncedRecords: syncedCount },
      });

      return NextResponse.json({ ok: true, syncedCount });
    }

    return NextResponse.json({ error: "Unknown workspace action" }, { status: 400 });
  } catch (err) {
    console.error("Workspace POST error:", err);
    return NextResponse.json(
      { error: "Workspace operation failed." },
      { status: 500 }
    );
  }
}
