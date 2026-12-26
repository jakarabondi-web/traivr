-- More detail for the Analytics page: region, map position, window width, signed-in or not.
ALTER TABLE "page_views" ADD COLUMN "region" TEXT;
ALTER TABLE "page_views" ADD COLUMN "latitude" DOUBLE PRECISION;
ALTER TABLE "page_views" ADD COLUMN "longitude" DOUBLE PRECISION;
ALTER TABLE "page_views" ADD COLUMN "screenWidth" INTEGER;
ALTER TABLE "page_views" ADD COLUMN "signedIn" BOOLEAN NOT NULL DEFAULT false;
