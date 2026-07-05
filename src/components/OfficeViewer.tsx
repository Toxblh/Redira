import { useEffect, useRef, useState } from 'react';
import type { PptxViewer as PptxViewerInstance } from '@aiden0z/pptx-renderer';

interface Props {
  src: string;
  filename: string;
}

function ViewerStatus({ error, loading }: { error: string; loading: boolean }) {
  if (!error && !loading) return null;
  return (
    <div className={error ? 'office-viewer-error' : 'office-viewer-loading'} role="status">
      {error ? `Не удалось открыть документ: ${error}` : 'Открываю документ…'}
    </div>
  );
}

function DocxViewer({ src }: { src: string }) {
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    setHtml('');
    setError('');
    setLoading(true);
    void (async () => {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const arrayBuffer = await response.arrayBuffer();
        const [{ default: mammoth }, { default: DOMPurify }] = await Promise.all([
          import('mammoth'),
          import('dompurify'),
        ]);
        const result = await mammoth.convertToHtml(
          { arrayBuffer },
          { convertImage: mammoth.images.dataUri, externalFileAccess: false },
        );
        if (!cancelled) setHtml(DOMPurify.sanitize(result.value));
      } catch (cause) {
        if (!cancelled && (cause as Error).name !== 'AbortError') {
          setError(cause instanceof Error ? cause.message : 'Ошибка DOCX viewer');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [src]);

  return (
    <div className="office-viewer docx-viewer">
      {html && <article className="mammoth-document" dangerouslySetInnerHTML={{ __html: html }} />}
      <ViewerStatus error={error} loading={loading} />
    </div>
  );
}

function PptxViewer({ src }: { src: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let viewer: PptxViewerInstance | undefined;

    setError('');
    setLoading(true);
    void (async () => {
      try {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const arrayBuffer = await response.arrayBuffer();
        const { PptxViewer, RECOMMENDED_ZIP_LIMITS } = await import('@aiden0z/pptx-renderer');
        if (cancelled || !containerRef.current) return;

        viewer = await PptxViewer.open(arrayBuffer, containerRef.current, {
          renderMode: 'list',
          fitMode: 'contain',
          scrollContainer: containerRef.current,
          zipLimits: RECOMMENDED_ZIP_LIMITS,
          lazySlides: true,
          lazyMedia: true,
          pdfjs: false,
          signal: controller.signal,
          listOptions: {
            windowed: true,
            initialSlides: 4,
            batchSize: 4,
            showSlideLabels: true,
          },
        });
        if (cancelled) {
          viewer.destroy();
          viewer = undefined;
          return;
        }
      } catch (cause) {
        if (!cancelled && (cause as Error).name !== 'AbortError') {
          setError(cause instanceof Error ? cause.message : 'Ошибка PPTX viewer');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      viewer?.destroy();
      if (containerRef.current) containerRef.current.replaceChildren();
    };
  }, [src]);

  return (
    <div className="office-viewer pptx-viewer">
      <div ref={containerRef} className="office-viewer-host" />
      <ViewerStatus error={error} loading={loading} />
    </div>
  );
}

export function OfficeViewer({ src, filename }: Props) {
  const extension = filename.split('.').pop()?.toLowerCase();
  if (extension === 'docx') return <DocxViewer src={src} />;
  if (extension === 'pptx') return <PptxViewer src={src} />;
  return <div className="office-viewer-error">Этот формат не поддерживается</div>;
}
