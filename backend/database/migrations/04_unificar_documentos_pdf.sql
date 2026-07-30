BEGIN;

ALTER TABLE public.restricciones_alimentarias
ADD COLUMN IF NOT EXISTS id_archivo_sustento BIGINT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_restriccion_archivo_sustento'
          AND conrelid = 'public.restricciones_alimentarias'::regclass
    ) THEN
        ALTER TABLE public.restricciones_alimentarias
        ADD CONSTRAINT fk_restriccion_archivo_sustento
        FOREIGN KEY (id_archivo_sustento)
        REFERENCES public.archivos(id)
        ON DELETE SET NULL;
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_restricciones_archivo_sustento
ON public.restricciones_alimentarias(id_archivo_sustento);

COMMIT;
