/**
 * Row offset of a listing page. A page number comes straight from the URL, so it can be absurd (?page=Infinity, 1e20):
 * (page - 1) * size then overflows Postgres bigint and the whole grid (or the blog metadata) throws. Capping the offset
 * far above any table size makes such pages empty, like every other page past the end. Titles and canonicals still
 * use the page number itself.
 */
export const MAX_OFFSET = 1_000_000_000;
export const pageOffset = (page: number, size: number) => Math.min((Math.max(1, page) - 1) * size, MAX_OFFSET);
