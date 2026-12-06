-- Drop the commerce columns that nothing reads any more.
--
-- A product is now a card plus an outbound link: the editor writes title,
-- category, price, currency, is_free, cta_text, description, image_url and
-- external_url. Files, galleries, download counting and the direct-selling
-- fulfilment switch went with the checkout removal, so their columns follow.
-- The catalogue rows themselves are kept.

begin;

-- The last reader of download_count, and it already pointed at page_orders,
-- which the ecommerce removal dropped.
drop function if exists public.record_download(uuid, uuid);

alter table public.page_products
  drop column if exists slug,
  drop column if exists images,
  drop column if exists file_name,
  drop column if exists file_size,
  drop column if exists file_type,
  drop column if exists download_count,
  drop column if exists purchase_count,
  drop column if exists fulfilment;

commit;
