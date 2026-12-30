-- Smart Warehouse · Bảng cho phần AI (cảnh báo bất thường, gợi ý nhập hàng)
-- Chạy một lần trong Supabase SQL Editor. Chạy lại nhiều lần vẫn an toàn. Không sửa bảng nghiệp vụ nào.
-- Hoàn tác: xem khối ROLLBACK ở cuối file.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_alerts (
  alert_id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at       timestamptz NOT NULL DEFAULT now(),
  risk             integer     NOT NULL CHECK (risk BETWEEN 0 AND 100),
  kind             varchar(20) NOT NULL,
  reasons          jsonb       NOT NULL,
  transaction_ids  jsonb       NOT NULL,
  user_id          bigint      NOT NULL,
  product_ids      jsonb       NOT NULL,
  quantity_base    bigint      NOT NULL,
  first_at         timestamptz NOT NULL,
  last_at          timestamptz NOT NULL,
  status           varchar(15) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'CONFIRMED', 'FALSE_ALARM', 'COUNT')),
  -- Ảnh chụp người xem xét: vẫn đọc được nếu tài khoản bị xóa sau này.
  reviewed_by      bigint,
  reviewed_by_name varchar(120),
  reviewed_at      timestamptz
);
CREATE INDEX IF NOT EXISTS ai_alerts_last_idx ON public.ai_alerts (last_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_restock (
  product_id        varchar(20) PRIMARY KEY REFERENCES public.products (product_id) ON DELETE CASCADE,
  lead_days         integer     NOT NULL DEFAULT 7 CHECK (lead_days BETWEEN 1 AND 60),
  -- Mức trần này cũng được kiểm trong backend: đề xuất của AI không thể vượt qua.
  adjust_percent    integer     CHECK (adjust_percent BETWEEN -30 AND 50),
  adjust_event      varchar(80),
  adjust_until      date,
  approved_quantity bigint      CHECK (approved_quantity > 0),
  approved_by_name  varchar(120),
  approved_at       timestamptz,
  updated_by        bigint,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Chỉ giữ phân tích mới nhất của AI bên ngoài.
CREATE TABLE IF NOT EXISTS public.ai_insights (
  id         integer     PRIMARY KEY CHECK (id = 1),
  created_at timestamptz NOT NULL,
  model      varchar(80) NOT NULL,
  advice     jsonb       NOT NULL
);

-- Không mở cho Data API của Supabase: chỉ backend (kết nối PostgreSQL trực tiếp) đọc/ghi.
DO $$
DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_alerts', 'ai_restock', 'ai_insights'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('REVOKE ALL ON public.%I FROM %I', t, r); END IF;
    END LOOP;
    -- Nếu sau này dùng role ít quyền warehouse_app.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO warehouse_app', t);
      EXECUTE format('DROP POLICY IF EXISTS warehouse_app_%s ON public.%I', t, t);
      EXECUTE format('CREATE POLICY warehouse_app_%s ON public.%I FOR ALL TO warehouse_app USING (true) WITH CHECK (true)', t, t);
    END IF;
  END LOOP;
END $$;

COMMIT;

-- ROLLBACK (mất cảnh báo đã xem xét và cài đặt nhập hàng; dữ liệu kho không bị ảnh hưởng):
--   BEGIN;
--   DROP TABLE public.ai_alerts, public.ai_restock, public.ai_insights;
--   COMMIT;
