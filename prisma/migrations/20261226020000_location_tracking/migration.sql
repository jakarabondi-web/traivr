-- Where an account signed up from, and more detail on each location sighting.
-- All nullable or defaulted: nothing existing changes.
ALTER TABLE "users" ADD COLUMN "homeCountry" TEXT, ADD COLUMN "homeRegion" TEXT, ADD COLUMN "homeCity" TEXT, ADD COLUMN "homeSetAt" TIMESTAMP(3);
ALTER TABLE "location_signals" ADD COLUMN "timezone" TEXT, ADD COLUMN "deviceTimezone" TEXT, ADD COLUMN "asn" TEXT, ADD COLUMN "event" TEXT, ADD COLUMN "clockMismatch" BOOLEAN NOT NULL DEFAULT false;
