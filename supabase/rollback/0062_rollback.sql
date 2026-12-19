-- Back to 0061: deploy the previous application code first (the impression beacon posts to /api/impression).
-- Drops only the new table (impressions history is lost; no other table is touched).
DROP TABLE IF EXISTS public.photographer_impressions;
