-- Complete the schema previously applied by db push, starting from the two auth migrations.
BEGIN;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "phoneNumber" TEXT,
ADD COLUMN     "phoneNumberVerified" BOOLEAN;

-- CreateTable
CREATE TABLE "UserUid" (
    "userId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserUid_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PremiumAccessGrant" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PremiumAccessGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMusicSearchCache" (
    "key" TEXT NOT NULL,
    "userId" TEXT,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiMusicSearchCache_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audiocom_connection" (
    "id" TEXT NOT NULL DEFAULT 'audiocom',
    "clientId" TEXT,
    "redirectUri" TEXT,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "accountName" TEXT,
    "connectedAt" TIMESTAMP(3),
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "refreshLockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audiocom_connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audiocom_featured_collection" (
    "collectionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "audiocom_featured_collection_pkey" PRIMARY KEY ("collectionId")
);

-- CreateTable
CREATE TABLE "AudiusRequestBudget" (
    "id" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "requestCount" INTEGER NOT NULL DEFAULT 0,
    "nextRequestAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AudiusRequestBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotUse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotUse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildAnnouncement" (
    "id" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "announcedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuildAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "profileRole" TEXT NOT NULL DEFAULT 'fan',
    "profileVisibility" TEXT NOT NULL DEFAULT 'private',
    "followersVisibility" TEXT NOT NULL DEFAULT 'private',
    "followingVisibility" TEXT NOT NULL DEFAULT 'private',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserFollow" (
    "id" TEXT NOT NULL,
    "followerId" TEXT NOT NULL,
    "followedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserFollow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeaturedCatalogState" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "generation" INTEGER NOT NULL DEFAULT 0,
    "bumpedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeaturedCatalogState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyUserImport" (
    "id" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "legacyUserId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegacyUserImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ListeningEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "albumId" TEXT NOT NULL,
    "catalogProvider" TEXT NOT NULL DEFAULT 'legacy',
    "albumName" TEXT NOT NULL,
    "artistName" TEXT NOT NULL,
    "artworkUrl" TEXT,
    "releaseDate" TEXT,
    "genre" TEXT,
    "trackCount" INTEGER,
    "storeUrl" TEXT,
    "rating" DOUBLE PRECISION NOT NULL,
    "note" TEXT NOT NULL,
    "listenedOn" TIMESTAMP(3) NOT NULL,
    "context" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListeningEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LyricsTranscriptionCache" (
    "id" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "authTag" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "language" TEXT,
    "durationSeconds" DOUBLE PRECISION,
    "lineCount" INTEGER NOT NULL,
    "droppedSegments" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LyricsTranscriptionCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "participantAId" TEXT NOT NULL,
    "participantBId" TEXT NOT NULL,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitorRun" (
    "id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "durationMs" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "results" JSONB NOT NULL,

    CONSTRAINT "MonitorRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitorHeartbeat" (
    "name" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "detail" TEXT,

    CONSTRAINT "MonitorHeartbeat_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "UserMusicCollection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "folderId" TEXT,
    "shareId" TEXT,
    "sharedAt" TIMESTAMP(3),
    "spotifySource" TEXT,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserMusicCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserMusicCollectionItem" (
    "id" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "title" TEXT,
    "creatorName" TEXT,
    "artworkUrl" TEXT,
    "sourceUrl" TEXT,
    "artistUrl" TEXT,
    "durationSeconds" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "UserMusicCollectionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MusicFreePreviewUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "consumedMilliseconds" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MusicFreePreviewUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserMusicFolder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMusicFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSavedStation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "artworkUrl" TEXT,
    "country" TEXT,
    "tags" TEXT,
    "homepage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserSavedStation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPodcastFollow" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "podcastId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "artworkUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPodcastFollow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserPlaybackHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "qualifiedId" TEXT NOT NULL,
    "playbackMode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artistName" TEXT NOT NULL,
    "artworkUrl" TEXT,
    "sourceLabel" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "albumId" TEXT,
    "durationSeconds" INTEGER,
    "playCount" INTEGER NOT NULL DEFAULT 1,
    "lastPlayedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPlaybackHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserHiddenItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserHiddenItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MusicPlaybackSource" (
    "id" TEXT NOT NULL,
    "albumId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "completeness" TEXT NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteLength" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MusicPlaybackSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MusicRightsEvidence" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "albumId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "grant" TEXT NOT NULL,
    "durationSeconds" DOUBLE PRECISION NOT NULL,
    "evidenceFileKey" TEXT NOT NULL,
    "evidenceMimeType" TEXT NOT NULL,
    "evidenceByteLength" INTEGER NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedByUserId" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MusicRightsEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MusicPlay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "qualifiedId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MusicPlay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "expectedPriceCents" INTEGER NOT NULL,
    "expectedAvailability" BOOLEAN NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductCheck" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3),

    CONSTRAINT "ProductCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicUpload" (
    "id" TEXT NOT NULL,
    "uploaderUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artist" TEXT,
    "blobUrl" TEXT NOT NULL,
    "blobPathname" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteLength" INTEGER NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "playCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lyrics" TEXT,
    "lyricsRightsConfirmed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PublicUpload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicUploadReport" (
    "id" TEXT NOT NULL,
    "uploadId" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicUploadReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PublicUploadPlay" (
    "id" TEXT NOT NULL,
    "uploadId" TEXT NOT NULL,
    "listenerKey" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PublicUploadPlay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActionRateLimit" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "identityHash" TEXT NOT NULL,
    "timestamps" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ActionRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationCache" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationHidden" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationHidden_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecommendationCommunity" (
    "qualifiedId" TEXT NOT NULL,
    "listeners" INTEGER NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecommendationCommunity_pkey" PRIMARY KEY ("qualifiedId")
);

-- CreateTable
CREATE TABLE "SiteVisit" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "visitorHash" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "referrerHost" TEXT,
    "country" TEXT,
    "device" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SiteVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkynetState" (
    "id" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "streaks" JSONB NOT NULL,
    "calmStreak" INTEGER NOT NULL DEFAULT 0,
    "incidentSince" TIMESTAMP(3),
    "incidentKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastNotifiedAt" TIMESTAMP(3),
    "firewallVersion" INTEGER,
    "lastSignals" JSONB,
    "learning" JSONB,
    "defense" JSONB,
    "trustedIps" JSONB,
    "defensePausedUntil" TIMESTAMP(3),
    "defenseResumedAt" TIMESTAMP(3),
    "lockedUntil" TIMESTAMP(3),

    CONSTRAINT "SkynetState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SkynetEvent" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "report" TEXT NOT NULL,
    "keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notified" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SkynetEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoPlanSelection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "billingPeriod" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolcoPlanSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoIapSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "storeSubId" TEXT NOT NULL,
    "latestOrderId" TEXT,
    "productId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "autoRenew" BOOLEAN NOT NULL DEFAULT true,
    "environment" TEXT NOT NULL,
    "accountToken" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "firstPaidAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolcoIapSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoProPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'default',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolcoProPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoProEntitlement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "checkoutOrderId" TEXT,
    "stripeCheckoutSessionId" TEXT,
    "paymentMode" TEXT,
    "paypalTransactionId" TEXT,
    "paypalMerchantId" TEXT,
    "bankCreditId" TEXT,
    "bankAccountId" TEXT,
    "amountEuroCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "verificationState" TEXT NOT NULL,
    "durationKey" TEXT NOT NULL,
    "durationKind" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolcoProEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoProStripeEntitlement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "checkoutOrderId" TEXT NOT NULL,
    "stripeCheckoutSessionId" TEXT NOT NULL,
    "paymentMode" TEXT NOT NULL,
    "amountEuroCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "verificationState" TEXT NOT NULL,
    "durationKey" TEXT NOT NULL,
    "durationKind" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolcoProStripeEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoProCheckoutOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amountEuroCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "paymentMode" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "durationKey" TEXT NOT NULL,
    "durationKind" TEXT NOT NULL,
    "stripeCheckoutSessionId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SolcoProCheckoutOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PremiumGrant" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "refKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PremiumGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferralCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Referral" (
    "id" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "inviteeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "qualifiedAt" TIMESTAMP(3),

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ListeningDay" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListeningDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRewardProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "birthday" TEXT,
    "founderNumber" INTEGER,
    "founderCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserRewardProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolcoSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "stripeCustomerId" TEXT NOT NULL,
    "stripeSubscriptionId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "firstPaidAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolcoSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayPalBillingPlan" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "paypalPlanId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayPalBillingPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayPalSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "paypalSubscriptionId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "nextBillingAt" TIMESTAMP(3),
    "firstPaidAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayPalSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SongDownloadResolution" (
    "key" TEXT NOT NULL,
    "audiusTrackId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongDownloadResolution_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SongResolution" (
    "key" TEXT NOT NULL,
    "videoId" TEXT,
    "title" TEXT,
    "channelTitle" TEXT,
    "thumbnailUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongResolution_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "spotify_connection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "scope" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "spotify_connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramAccountLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "telegramChatId" TEXT NOT NULL,
    "telegramUsername" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramAccountLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelegramLinkChallenge" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelegramLinkChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TikTokClip" (
    "id" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "soundUrl" TEXT,
    "caption" TEXT,
    "genreSlug" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TikTokClip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tiktok_connection" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "openId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
    "scope" TEXT NOT NULL,
    "displayName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tiktok_connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "YouTubeSearchCache" (
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeSearchCache_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "YouTubeQuotaUsage" (
    "day" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YouTubeQuotaUsage_pkey" PRIMARY KEY ("day","bucket")
);

-- CreateTable
CREATE TABLE "YouTubeHistoryFetch" (
    "userId" TEXT NOT NULL,
    "qualifiedId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "YouTubeHistoryFetch_pkey" PRIMARY KEY ("userId","qualifiedId")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserUid_uid_key" ON "UserUid"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "PremiumAccessGrant_email_key" ON "PremiumAccessGrant"("email");

-- CreateIndex
CREATE INDEX "AiMusicSearchCache_expiresAt_idx" ON "AiMusicSearchCache"("expiresAt");

-- CreateIndex
CREATE INDEX "AiMusicSearchCache_userId_idx" ON "AiMusicSearchCache"("userId");

-- CreateIndex
CREATE INDEX "BotUse_userId_month_idx" ON "BotUse"("userId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "BuildAnnouncement_commitSha_key" ON "BuildAnnouncement"("commitSha");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfile_userId_key" ON "UserProfile"("userId");

-- CreateIndex
CREATE INDEX "UserProfile_profileVisibility_profileRole_updatedAt_idx" ON "UserProfile"("profileVisibility", "profileRole", "updatedAt");

-- CreateIndex
CREATE INDEX "UserFollow_followerId_createdAt_idx" ON "UserFollow"("followerId", "createdAt");

-- CreateIndex
CREATE INDEX "UserFollow_followedId_createdAt_idx" ON "UserFollow"("followedId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserFollow_followerId_followedId_key" ON "UserFollow"("followerId", "followedId");

-- CreateIndex
CREATE INDEX "LegacyUserImport_userId_idx" ON "LegacyUserImport"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LegacyUserImport_sourceKey_legacyUserId_key" ON "LegacyUserImport"("sourceKey", "legacyUserId");

-- CreateIndex
CREATE INDEX "ListeningEntry_userId_listenedOn_idx" ON "ListeningEntry"("userId", "listenedOn");

-- CreateIndex
CREATE INDEX "ListeningEntry_userId_createdAt_idx" ON "ListeningEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ListeningEntry_userId_albumId_idx" ON "ListeningEntry"("userId", "albumId");

-- CreateIndex
CREATE UNIQUE INDEX "LyricsTranscriptionCache_keyHash_key" ON "LyricsTranscriptionCache"("keyHash");

-- CreateIndex
CREATE INDEX "LyricsTranscriptionCache_lastUsedAt_idx" ON "LyricsTranscriptionCache"("lastUsedAt");

-- CreateIndex
CREATE INDEX "Conversation_participantAId_lastMessageAt_idx" ON "Conversation"("participantAId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "Conversation_participantBId_lastMessageAt_idx" ON "Conversation"("participantBId", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_participantAId_participantBId_key" ON "Conversation"("participantAId", "participantBId");

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_id_idx" ON "Message"("conversationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "MonitorRun_startedAt_idx" ON "MonitorRun"("startedAt");

-- CreateIndex
CREATE INDEX "UserMusicCollection_userId_kind_idx" ON "UserMusicCollection"("userId", "kind");

-- CreateIndex
CREATE INDEX "UserMusicCollection_folderId_idx" ON "UserMusicCollection"("folderId");

-- CreateIndex
CREATE INDEX "UserMusicCollection_shareId_idx" ON "UserMusicCollection"("shareId");

-- CreateIndex
CREATE INDEX "UserMusicCollection_userId_spotifySource_idx" ON "UserMusicCollection"("userId", "spotifySource");

-- CreateIndex
CREATE UNIQUE INDEX "UserMusicCollection_userId_name_key" ON "UserMusicCollection"("userId", "name");

-- CreateIndex
CREATE INDEX "UserMusicCollectionItem_source_expiresAt_idx" ON "UserMusicCollectionItem"("source", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserMusicCollectionItem_collectionId_source_sourceId_key" ON "UserMusicCollectionItem"("collectionId", "source", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "MusicFreePreviewUsage_userId_key" ON "MusicFreePreviewUsage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserMusicFolder_userId_name_key" ON "UserMusicFolder"("userId", "name");

-- CreateIndex
CREATE INDEX "UserSavedStation_userId_createdAt_idx" ON "UserSavedStation"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserSavedStation_userId_stationId_key" ON "UserSavedStation"("userId", "stationId");

-- CreateIndex
CREATE INDEX "UserPodcastFollow_userId_createdAt_idx" ON "UserPodcastFollow"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserPodcastFollow_userId_podcastId_key" ON "UserPodcastFollow"("userId", "podcastId");

-- CreateIndex
CREATE INDEX "UserPlaybackHistory_userId_lastPlayedAt_idx" ON "UserPlaybackHistory"("userId", "lastPlayedAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserPlaybackHistory_userId_qualifiedId_key" ON "UserPlaybackHistory"("userId", "qualifiedId");

-- CreateIndex
CREATE UNIQUE INDEX "UserHiddenItem_userId_kind_itemId_key" ON "UserHiddenItem"("userId", "kind", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "MusicPlaybackSource_fileKey_key" ON "MusicPlaybackSource"("fileKey");

-- CreateIndex
CREATE INDEX "MusicPlaybackSource_albumId_trackId_completeness_active_idx" ON "MusicPlaybackSource"("albumId", "trackId", "completeness", "active");

-- CreateIndex
CREATE UNIQUE INDEX "MusicRightsEvidence_sourceId_key" ON "MusicRightsEvidence"("sourceId");

-- CreateIndex
CREATE INDEX "MusicRightsEvidence_albumId_trackId_grant_validUntil_idx" ON "MusicRightsEvidence"("albumId", "trackId", "grant", "validUntil");

-- CreateIndex
CREATE INDEX "MusicPlay_userId_month_idx" ON "MusicPlay"("userId", "month");

-- CreateIndex
CREATE INDEX "MusicPlay_userId_qualifiedId_createdAt_idx" ON "MusicPlay"("userId", "qualifiedId", "createdAt");

-- CreateIndex
CREATE INDEX "Shop_userId_createdAt_idx" ON "Shop"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Product_shopId_updatedAt_idx" ON "Product"("shopId", "updatedAt");

-- CreateIndex
CREATE INDEX "ProductCheck_productId_createdAt_idx" ON "ProductCheck"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "ProductCheck_userId_createdAt_idx" ON "ProductCheck"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicUpload_blobUrl_key" ON "PublicUpload"("blobUrl");

-- CreateIndex
CREATE UNIQUE INDEX "PublicUpload_blobPathname_key" ON "PublicUpload"("blobPathname");

-- CreateIndex
CREATE INDEX "PublicUpload_published_playCount_idx" ON "PublicUpload"("published", "playCount");

-- CreateIndex
CREATE INDEX "PublicUpload_uploaderUserId_createdAt_idx" ON "PublicUpload"("uploaderUserId", "createdAt");

-- CreateIndex
CREATE INDEX "PublicUploadReport_uploadId_idx" ON "PublicUploadReport"("uploadId");

-- CreateIndex
CREATE UNIQUE INDEX "PublicUploadReport_uploadId_reporterUserId_key" ON "PublicUploadReport"("uploadId", "reporterUserId");

-- CreateIndex
CREATE INDEX "PublicUploadPlay_createdAt_idx" ON "PublicUploadPlay"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublicUploadPlay_uploadId_listenerKey_day_key" ON "PublicUploadPlay"("uploadId", "listenerKey", "day");

-- CreateIndex
CREATE INDEX "ActionRateLimit_updatedAt_idx" ON "ActionRateLimit"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ActionRateLimit_action_identityHash_key" ON "ActionRateLimit"("action", "identityHash");

-- CreateIndex
CREATE UNIQUE INDEX "RecommendationCache_userId_key" ON "RecommendationCache"("userId");

-- CreateIndex
CREATE INDEX "RecommendationCache_generatedAt_idx" ON "RecommendationCache"("generatedAt");

-- CreateIndex
CREATE INDEX "RecommendationHidden_userId_createdAt_idx" ON "RecommendationHidden"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RecommendationHidden_userId_itemKey_key" ON "RecommendationHidden"("userId", "itemKey");

-- CreateIndex
CREATE INDEX "SiteVisit_day_visitorHash_idx" ON "SiteVisit"("day", "visitorHash");

-- CreateIndex
CREATE INDEX "SiteVisit_day_path_idx" ON "SiteVisit"("day", "path");

-- CreateIndex
CREATE INDEX "SiteVisit_createdAt_idx" ON "SiteVisit"("createdAt");

-- CreateIndex
CREATE INDEX "SkynetEvent_at_idx" ON "SkynetEvent"("at");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoPlanSelection_userId_key" ON "SolcoPlanSelection"("userId");

-- CreateIndex
CREATE INDEX "SolcoIapSubscription_userId_state_idx" ON "SolcoIapSubscription"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoIapSubscription_platform_storeSubId_key" ON "SolcoIapSubscription"("platform", "storeSubId");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProPreference_userId_key" ON "SolcoProPreference"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProEntitlement_paypalTransactionId_key" ON "SolcoProEntitlement"("paypalTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProEntitlement_bankCreditId_key" ON "SolcoProEntitlement"("bankCreditId");

-- CreateIndex
CREATE INDEX "SolcoProEntitlement_userId_verificationState_validFrom_vali_idx" ON "SolcoProEntitlement"("userId", "verificationState", "validFrom", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProStripeEntitlement_checkoutOrderId_key" ON "SolcoProStripeEntitlement"("checkoutOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProStripeEntitlement_stripeCheckoutSessionId_key" ON "SolcoProStripeEntitlement"("stripeCheckoutSessionId");

-- CreateIndex
CREATE INDEX "SolcoProStripeEntitlement_userId_verificationState_validFro_idx" ON "SolcoProStripeEntitlement"("userId", "verificationState", "validFrom", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoProCheckoutOrder_stripeCheckoutSessionId_key" ON "SolcoProCheckoutOrder"("stripeCheckoutSessionId");

-- CreateIndex
CREATE INDEX "SolcoProCheckoutOrder_userId_createdAt_idx" ON "SolcoProCheckoutOrder"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PremiumGrant_refKey_key" ON "PremiumGrant"("refKey");

-- CreateIndex
CREATE INDEX "PremiumGrant_userId_endsAt_idx" ON "PremiumGrant"("userId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralCode_userId_key" ON "ReferralCode"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ReferralCode_code_key" ON "ReferralCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Referral_inviteeId_key" ON "Referral"("inviteeId");

-- CreateIndex
CREATE INDEX "Referral_inviterId_qualifiedAt_idx" ON "Referral"("inviterId", "qualifiedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ListeningDay_userId_day_key" ON "ListeningDay"("userId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "UserRewardProfile_userId_key" ON "UserRewardProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SolcoSubscription_stripeSubscriptionId_key" ON "SolcoSubscription"("stripeSubscriptionId");

-- CreateIndex
CREATE INDEX "SolcoSubscription_userId_status_idx" ON "SolcoSubscription"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PayPalBillingPlan_key_key" ON "PayPalBillingPlan"("key");

-- CreateIndex
CREATE UNIQUE INDEX "PayPalSubscription_paypalSubscriptionId_key" ON "PayPalSubscription"("paypalSubscriptionId");

-- CreateIndex
CREATE INDEX "PayPalSubscription_userId_status_idx" ON "PayPalSubscription"("userId", "status");

-- CreateIndex
CREATE INDEX "SongDownloadResolution_expiresAt_idx" ON "SongDownloadResolution"("expiresAt");

-- CreateIndex
CREATE INDEX "SongResolution_expiresAt_idx" ON "SongResolution"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "spotify_connection_userId_key" ON "spotify_connection"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAccountLink_userId_key" ON "TelegramAccountLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramAccountLink_telegramChatId_key" ON "TelegramAccountLink"("telegramChatId");

-- CreateIndex
CREATE UNIQUE INDEX "TelegramLinkChallenge_code_key" ON "TelegramLinkChallenge"("code");

-- CreateIndex
CREATE INDEX "TelegramLinkChallenge_userId_idx" ON "TelegramLinkChallenge"("userId");

-- CreateIndex
CREATE INDEX "TelegramLinkChallenge_expiresAt_idx" ON "TelegramLinkChallenge"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TikTokClip_videoId_key" ON "TikTokClip"("videoId");

-- CreateIndex
CREATE INDEX "TikTokClip_genreSlug_createdAt_idx" ON "TikTokClip"("genreSlug", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "tiktok_connection_userId_key" ON "tiktok_connection"("userId");

-- CreateIndex
CREATE INDEX "YouTubeSearchCache_expiresAt_idx" ON "YouTubeSearchCache"("expiresAt");

-- CreateIndex
CREATE INDEX "YouTubeSearchCache_createdAt_idx" ON "YouTubeSearchCache"("createdAt");

-- CreateIndex
CREATE INDEX "YouTubeQuotaUsage_updatedAt_idx" ON "YouTubeQuotaUsage"("updatedAt");

-- CreateIndex
CREATE INDEX "YouTubeHistoryFetch_fetchedAt_idx" ON "YouTubeHistoryFetch"("fetchedAt");

-- CreateIndex
CREATE INDEX "user_phoneNumber_idx" ON "user"("phoneNumber");

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserMusicCollectionItem" ADD CONSTRAINT "UserMusicCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "UserMusicCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MusicRightsEvidence" ADD CONSTRAINT "MusicRightsEvidence_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "MusicPlaybackSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductCheck" ADD CONSTRAINT "ProductCheck_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicUploadReport" ADD CONSTRAINT "PublicUploadReport_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "PublicUpload"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublicUploadPlay" ADD CONSTRAINT "PublicUploadPlay_uploadId_fkey" FOREIGN KEY ("uploadId") REFERENCES "PublicUpload"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
