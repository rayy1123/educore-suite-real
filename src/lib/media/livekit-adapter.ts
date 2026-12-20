import { AccessToken, TrackSource } from "livekit-server-sdk";

export interface LiveKitEnvConfig {
  url: string | null;
  apiKey: string | null;
  apiSecret: string | null;
  defaultTtlSeconds: number;
  configured: boolean;
}

export function getLiveKitConfig(
  override?: Partial<{
    url: string;
    apiKey: string;
    apiSecret: string;
    defaultTtlSeconds: number;
  }>,
): LiveKitEnvConfig {
  const rawUrl = (override?.url ?? process.env.LIVEKIT_URL ?? "").trim();
  const apiKey = (override?.apiKey ?? process.env.LIVEKIT_API_KEY ?? "").trim();
  const apiSecret = (
    override?.apiSecret ??
    process.env.LIVEKIT_API_SECRET ??
    ""
  ).trim();

  const parsedTtl = Number.parseInt(
    String(
      override?.defaultTtlSeconds ??
        process.env.LIVEKIT_TOKEN_TTL_SECONDS ??
        "600",
    ),
    10,
  );
  const defaultTtlSeconds =
    Number.isFinite(parsedTtl) && parsedTtl >= 60 && parsedTtl <= 1800
      ? parsedTtl
      : 600;

  const hasValidScheme =
    rawUrl.startsWith("wss://") ||
    rawUrl.startsWith("ws://") ||
    rawUrl.startsWith("https://") ||
    rawUrl.startsWith("http://");

  const configured = Boolean(
    hasValidScheme && apiKey.length > 0 && apiSecret.length >= 16,
  );

  return {
    url: configured ? rawUrl : null,
    apiKey: configured ? apiKey : null,
    apiSecret: configured ? apiSecret : null,
    defaultTtlSeconds,
    configured,
  };
}

export function buildLiveKitRoomName(
  examEventId: string,
  examRoomId: string,
): string {
  return `exam:${examEventId}:room:${examRoomId}`;
}

export function buildStudentParticipantIdentity(studentId: string): string {
  return `student:${studentId}`;
}

export function buildProctorParticipantIdentity(teacherId: string): string {
  return `proctor:${teacherId}`;
}

export interface IssueLiveKitTokenParams {
  role: "STUDENT" | "PROCTOR";
  examEventId: string;
  examRoomId: string;
  participantId: string;
  participantDisplayName: string;
  eventEndsAt: Date | string;
  now?: Date;
  configOverride?: Partial<{
    url: string;
    apiKey: string;
    apiSecret: string;
    defaultTtlSeconds: number;
  }>;
}

export interface IssuedMediaTokenResult {
  configured: boolean;
  url: string | null;
  token: string | null;
  roomName: string;
  participantIdentity: string;
  role: "STUDENT" | "PROCTOR";
  ttlSeconds: number;
  expiresAt: string | null;
}

export async function issueProctoringLiveKitToken(
  params: IssueLiveKitTokenParams,
): Promise<IssuedMediaTokenResult> {
  const cfg = getLiveKitConfig(params.configOverride);
  const roomName = buildLiveKitRoomName(params.examEventId, params.examRoomId);
  const participantIdentity =
    params.role === "STUDENT"
      ? buildStudentParticipantIdentity(params.participantId)
      : buildProctorParticipantIdentity(params.participantId);

  if (!cfg.configured || !cfg.url || !cfg.apiKey || !cfg.apiSecret) {
    return {
      configured: false,
      url: null,
      token: null,
      roomName,
      participantIdentity,
      role: params.role,
      ttlSeconds: 0,
      expiresAt: null,
    };
  }

  const now = params.now ?? new Date();
  const endsAtMs = new Date(params.eventEndsAt).getTime();
  const remainingEventSeconds = Math.floor((endsAtMs - now.getTime()) / 1000);
  if (!Number.isFinite(remainingEventSeconds) || remainingEventSeconds <= 0) {
    throw new Error("EVENT_ENDED");
  }

  // Clamp token TTL so it never outlives the ExamEvent window
  const ttlSeconds = Math.max(
    1,
    Math.min(cfg.defaultTtlSeconds, remainingEventSeconds),
  );

  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity: participantIdentity,
    name: params.participantDisplayName,
    ttl: ttlSeconds,
  });

  if (params.role === "STUDENT") {
    at.addGrant({
      roomJoin: true,
      room: roomName,
      roomCreate: false,
      roomList: false,
      roomAdmin: false,
      roomRecord: false,
      canPublish: true,
      canPublishSources: [TrackSource.SCREEN_SHARE],
      canSubscribe: false,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
  } else {
    at.addGrant({
      roomJoin: true,
      room: roomName,
      roomCreate: false,
      roomList: false,
      roomAdmin: false,
      roomRecord: false,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
  }

  const jwt = await at.toJwt();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

  return {
    configured: true,
    url: cfg.url,
    token: jwt,
    roomName,
    participantIdentity,
    role: params.role,
    ttlSeconds,
    expiresAt,
  };
}
