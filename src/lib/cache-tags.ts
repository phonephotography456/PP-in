/** Granular cache tags for targeted invalidation. */

// Master data (services, states, cities, brands, models) — rarely change
export const MASTER_DATA_TAG = "master-data";

// Homepage content (banners, featured items, sections)
export const HOMEPAGE_TAG = "homepage";

// Package data — can be scoped to photographer or global
export const PACKAGES_TAG = "packages";
export const packagesTag = (photographerId?: string) =>
  photographerId ? `packages:${photographerId}` : PACKAGES_TAG;

// Photographer data — scoped to photographer
export const PHOTOGRAPHERS_TAG = "photographers";
export const photographerTag = (id: string) => `photographer:${id}`;

// Portfolio data — scoped to photographer
export const PORTFOLIO_TAG = "portfolio";
export const portfolioTag = (photographerId: string) => `portfolio:${photographerId}`;

// Reviews — scoped to photographer and optionally service
export const REVIEWS_TAG = "reviews";
export const reviewsTag = (photographerId: string, serviceId?: string) =>
  serviceId ? `reviews:${photographerId}:${serviceId}` : `reviews:${photographerId}`;

// CMS content (blog posts, landing pages)
export const CMS_TAG = "cms";
export const blogTag = (slug?: string) => (slug ? `blog:${slug}` : "blog");
export const landingTag = (slug?: string) => (slug ? `landing:${slug}` : "landing");

// Location data
export const LOCATIONS_TAG = "locations";

// Profile data (photographer profile page)
export const PROFILE_TAG = "profile";
export const profileTag = (slug: string) => `profile:${slug}`;

// Service showcase (homepage service sections)
export const SERVICE_SHOWCASE_TAG = "service-showcase";
export const serviceShowcaseTag = (serviceSlug: string) => `service-showcase:${serviceSlug}`;