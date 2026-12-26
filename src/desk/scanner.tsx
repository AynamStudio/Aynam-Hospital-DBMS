import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router-dom";
import { api } from "./api";
import { prepareBarcode } from "./barcode";
import { Page } from "./ui";

const FORMAT_EAN_13 = 7;
const FORMAT_EAN_8 = 6;
const FORMAT_UPC_A = 14;
const FORMAT_UPC_E = 15;
const FORMAT_CODE_128 = 4;
const FORMAT_CODE_39 = 2;
const FORMAT_QR = 11;
const FORMATS = [FORMAT_EAN_13, FORMAT_EAN_8, FORMAT_UPC_A, FORMAT_UPC_E, FORMAT_CODE_128, FORMAT_CODE_39, FORMAT_QR];

type Status = "starting" | "ready" | "detecting" | "detected" | "denied" | "unavailable" | "busy" | "unsupported" | "invalid";

const STATUS_TEXT: Record<Status, string> = {
  starting: "Starting camera",
  ready: "Camera ready",
  detecting: "Detecting...",
  detected: "Barcode detected",
  denied: "Camera permission denied",
  unavailable: "Camera unavailable",
  busy: "Camera already in use",
  unsupported: "Live camera needs a secure page",
  invalid: "That barcode could not be used",
};

type BarcodeHit = { rawValue?: string };
type DetectorCtor = new (options?: { formats?: string[] }) => { detect: (source: CanvasImageSource) => Promise<BarcodeHit[]> };

function liveCameraAllowed() {
  return Boolean(window.isSecureContext && navigator.mediaDevices?.getUserMedia);
}

function cameraLabel(stream: MediaStream) {
  return stream.getVideoTracks()[0]?.label || "";
}

function frameLooksBlank(video: HTMLVideoElement) {
  if (!video.videoWidth || !video.videoHeight) return false;
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 24;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.drawImage(video, 0, 0, 32, 24);
  const pixels = context.getImageData(0, 0, 32, 24).data;
  let green = 0;
  const total = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 1] > 140 && pixels[i] < 90 && pixels[i + 2] < 90) green += 1;
  }
  return green / total > 0.82;
}

async function decodeImageFile(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const Detector = (window as Window & { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (Detector) {
      const hits = await new Detector({ formats: ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39"] }).detect(image);
      if (hits[0]?.rawValue) return hits[0].rawValue;
    }
    const lib = await import("@zxing/library");
    const { BrowserMultiFormatReader } = await import("@zxing/browser");
    const hints = new Map();
    hints.set(lib.DecodeHintType.POSSIBLE_FORMATS, FORMATS);
    hints.set(lib.DecodeHintType.TRY_HARDER, true);
    const reader = new BrowserMultiFormatReader(hints);
    const result = await reader.decodeFromImageElement(image);
    return result.getText();
  } finally {
    URL.revokeObjectURL(url);
  }
}

type TrackWindow = Window & { __aipfCameraTracks?: MediaStreamTrack[] };

function publishTracks(tracks: MediaStreamTrack[]) {
  const view = window as TrackWindow & { __aipfLastTracks?: MediaStreamTrack[] };
  view.__aipfCameraTracks = tracks;
  if (tracks.length) view.__aipfLastTracks = tracks;
}

function cameraError(err: unknown): { status: Status; detail: string } {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return { status: "denied", detail: "Allow the camera in the browser prompt, or enter the barcode manually." };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError") {
    return { status: "unavailable", detail: "No camera was found. Enter the barcode manually." };
  }
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") {
    return { status: "busy", detail: "Close the other app using the camera, then retry." };
  }
  return { status: "unavailable", detail: err instanceof Error ? err.message : "The camera could not start. Enter the barcode manually." };
}

export function BarcodeScanner({ onClose, onUse }: { onClose: () => void; onUse: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onUseRef = useRef(onUse);
  const session = useRef(0);
  const controlsRef = useRef<{ stop: () => void } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const locked = useRef(false);
  const used = useRef(false);
  const [status, setStatus] = useState<Status>("starting");
  const [detail, setDetail] = useState("Point the camera at a barcode");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [code, setCode] = useState("");
  const [still, setStill] = useState("");
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { onUseRef.current = onUse; }, [onUse]);

  function release() {
    try { controlsRef.current?.stop(); } catch { /* already stopped */ }
    controlsRef.current = null;
    const stream = streamRef.current;
    const tracks = stream?.getTracks() || [];
    streamRef.current = null;
    tracks.forEach((track) => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
    const view = window as TrackWindow & { __aipfLastTracks?: MediaStreamTrack[] };
    if (tracks.length) view.__aipfLastTracks = tracks;
    publishTracks([]);
  }

  async function start(nextDeviceId = deviceId) {
    const mine = ++session.current;
    locked.current = false;
    setCode("");
    setStill("");
    setManualError("");
    setStatus("starting");
    setDetail("Point the camera at a barcode");
    release();
    if (!liveCameraAllowed()) {
      setStatus("unsupported");
      setDetail("This phone address cannot keep the live camera open. Take a photo of the QR, or type the code.");
      return;
    }
    try {
      const video = nextDeviceId
        ? { deviceId: { exact: nextDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
      } catch (err) {
        if (nextDeviceId) throw err;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (mine !== session.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      publishTracks(stream.getTracks());
      const view = window as TrackWindow & { __aipfCameraStarts?: number };
      view.__aipfCameraStarts = (view.__aipfCameraStarts || 0) + 1;
      setStatus("ready");
      setDetail("Camera ready");
      const listed = (await navigator.mediaDevices.enumerateDevices()).filter((item) => item.kind === "videoinput");
      if (mine !== session.current) return;
      setDevices(listed);
      const active = stream.getVideoTracks()[0]?.getSettings().deviceId || nextDeviceId;
      if (active) setDeviceId(active);
      const lib = await import("@zxing/library");
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      if (mine !== session.current) return;
      const hints = new Map();
      hints.set(lib.DecodeHintType.POSSIBLE_FORMATS, FORMATS);
      hints.set(lib.DecodeHintType.TRY_HARDER, false);
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 30, delayBetweenScanSuccess: 80 });
      const preview = videoRef.current;
      if (!preview) {
        release();
        return;
      }
      preview.srcObject = stream;
      preview.muted = true;
      preview.setAttribute("playsinline", "true");
      await preview.play().catch(() => undefined);
      await new Promise((resolve) => window.setTimeout(resolve, 280));
      if (mine !== session.current) return;
      if (/fake/i.test(cameraLabel(stream)) || frameLooksBlank(preview)) {
        release();
        setStatus("unavailable");
        setDetail("This screen has no real camera picture. Take a photo of the QR, or type the code.");
        return;
      }
      setStatus("detecting");
      const Detector = (window as Window & { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
      let nativeTimer = 0;
      if (Detector) {
        const detector = new Detector({ formats: ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39"] });
        let busy = false;
        nativeTimer = window.setInterval(() => {
          if (busy || locked.current || mine !== session.current || preview.readyState < 2) return;
          busy = true;
          detector.detect(preview).then((hits) => {
            const value = hits[0]?.rawValue || "";
            if (!value || locked.current || mine !== session.current) return;
            const prepared = prepareBarcode(value);
            if (prepared.error) return;
            locked.current = true;
            used.current = true;
            release();
            onUseRef.current(prepared.code);
            onClose();
          }).catch(() => undefined).finally(() => { busy = false; });
        }, 40);
      }
      const zxing = await reader.decodeFromStream(stream, preview, (result) => {
        if (locked.current || mine !== session.current || !result) return;
        const format = result.getBarcodeFormat();
        if (!FORMATS.includes(format)) {
          setStatus("invalid");
          setDetail("Unsupported barcode format. Scan an EAN, UPC, Code 128, or Code 39, or enter it manually.");
          return;
        }
        const prepared = prepareBarcode(result.getText() || "");
        if (prepared.error) {
          setStatus("invalid");
          setDetail(prepared.error);
          return;
        }
        locked.current = true;
        used.current = true;
        release();
        onUseRef.current(prepared.code);
        onClose();
      });
      controlsRef.current = {
        stop: () => {
          window.clearInterval(nativeTimer);
          zxing.stop();
        },
      };
      if (mine !== session.current) {
        release();
        return;
      }
      if (locked.current) return;
    } catch (err) {
      if (mine !== session.current || locked.current) return;
      release();
      const mapped = cameraError(err);
      setStatus(mapped.status);
      setDetail(mapped.detail);
    }
  }

  useEffect(() => {
    start();
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      session.current += 1;
      window.removeEventListener("keydown", onKey);
      release();
    };
    // The scanner owns its camera for this mount. Restart is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyCode(value: string) {
    if (used.current) return;
    const prepared = prepareBarcode(value);
    if (prepared.error) {
      setManualError(prepared.error);
      setStatus("invalid");
      setDetail(prepared.error);
      return;
    }
    used.current = true;
    locked.current = true;
    release();
    onUseRef.current(prepared.code);
    onClose();
  }

  function switchCamera() {
    if (devices.length < 2) return;
    const index = devices.findIndex((item) => item.deviceId === deviceId);
    const next = devices[(index + 1) % devices.length];
    setDeviceId(next.deviceId);
    start(next.deviceId);
  }

  const showVideo = status === "starting" || status === "ready" || status === "detecting" || status === "invalid";

  return createPortal(
    <div className="fixed inset-0 z-[25] bg-[#070b14]" role="presentation">
      <section
        className="flex h-dvh flex-col text-white"
        role="dialog"
        aria-modal="true"
        aria-label="QR scanner"
        data-scan-status={status}
      >
        <header className="flex items-center justify-between gap-3 px-4 py-3">
          <div>
            <strong className="block text-base">Scan QR</strong>
            <span className="text-xs text-white/70">Hold the medicine label inside the square</span>
          </div>
          <button ref={closeRef} type="button" className="inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-sm font-semibold" onClick={onClose}>Close</button>
        </header>
        <div className="relative min-h-0 flex-1 bg-black">
          <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" muted playsInline autoPlay hidden={!showVideo} />
          {showVideo && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <div className="relative h-[min(68vw,280px)] w-[min(68vw,280px)]">
                <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-xl border-l-4 border-t-4 border-white" />
                <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-xl border-r-4 border-t-4 border-white" />
                <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-xl border-b-4 border-l-4 border-white" />
                <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-xl border-b-4 border-r-4 border-white" />
                <span className="scan-line absolute left-3 right-3 h-0.5 bg-[#8ea2ff]" />
              </div>
            </div>
          )}
          {!showVideo && (
            <div className="absolute inset-0 grid place-items-center px-6 text-center">
              <p className="m-0 max-w-xs text-sm text-white/80">{detail}</p>
            </div>
          )}
        </div>
        <div className="grid gap-2 bg-[#0d1322] px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <p className="m-0 text-sm font-semibold" aria-live="polite" data-scan-state={status}>{status === "detecting" ? "Looking for the QR" : STATUS_TEXT[status]}</p>
          <p className="m-0 text-xs text-white/65">{detail}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-sm font-semibold" onClick={() => start(deviceId)}>Retry camera</button>
            {devices.length > 1 && <button type="button" className="inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-sm font-semibold" onClick={switchCamera}>Switch camera</button>}
            <label className="inline-flex h-10 cursor-pointer items-center rounded-full bg-white px-4 text-sm font-semibold text-navy">
              Photo of QR
              <input
                className="sr-only"
                aria-label="Take a photo of the QR"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  decodeImageFile(file).then((value) => applyCode(value)).catch(() => {
                    setStatus("invalid");
                    setDetail("That photo did not contain a readable QR. Take it again, closer and straight.");
                  });
                }}
              />
            </label>
          </div>
          <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(event) => { event.preventDefault(); applyCode(manual); }}>
            <input
              className="min-h-10 rounded-full border border-white/15 bg-white/10 px-4 text-white"
              value={manual}
              onChange={(event) => { setManual(event.target.value); setManualError(""); }}
              autoComplete="off"
              inputMode="text"
              placeholder="Or type the code"
              aria-label="Enter barcode manually"
            />
            <button type="submit" className="inline-flex h-10 items-center rounded-full bg-brand px-4 text-sm font-semibold text-white">Use</button>
          </form>
          {manualError && <p className="m-0 text-xs text-[#f0c36a]">{manualError}</p>}
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function PhonePair({ onUse }: { onUse: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pair, setPair] = useState<any>(null);
  const [error, setError] = useState("");
  const onUseRef = useRef(onUse);
  useEffect(() => {
    onUseRef.current = onUse;
  }, [onUse]);
  useEffect(() => {
    if (!open || !pair?.token) return;
    let stop = false;
    const tick = window.setInterval(async () => {
      if (stop) return;
      try {
        const row = await api<any>(`/api/scan-pairs/${encodeURIComponent(pair.token)}`);
        if (row.status === "ready" && row.code) {
          stop = true;
          window.clearInterval(tick);
          setOpen(false);
          onUseRef.current(row.code);
        }
      } catch (err) {
        stop = true;
        window.clearInterval(tick);
        setError(err instanceof Error ? err.message : "Pairing expired");
      }
    }, 1500);
    return () => {
      stop = true;
      window.clearInterval(tick);
    };
  }, [open, pair?.token]);
  if (!open) {
    return (
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => {
        setError("");
        api<any>("/api/scan-pairs", { method: "POST", body: JSON.stringify({ origin: window.location.origin }) })
          .then((row) => { setPair(row); setOpen(true); })
          .catch((err) => setError(err instanceof Error ? err.message : "Could not start pairing"));
      }}>Scan using phone</button>
    );
  }
  return (
    <div className="mt-2">
      <strong>Scan using phone</strong>
      <p className="text-muted">The code lasts two minutes and can be used once. Open it on the phone. It uses the HTTPS IP so the camera can stay open. It contains no patient information.</p>
      {pair?.svg ? <div className="mt-2 [&_svg]:h-[180px] [&_svg]:w-[180px]" dangerouslySetInnerHTML={{ __html: pair.svg }} /> : <p className="font-semibold tabular-nums text-brand">{pair?.url}</p>}
      {pair?.url && <p className="text-muted">{pair.url}</p>}
      {error && <p className="text-[#c47b12]">{error}</p>}
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

export function PairPage() {
  const { token } = useParams();
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  const [camera, setCamera] = useState(false);
  async function send(code: string) {
    const prepared = prepareBarcode(code);
    if (prepared.error) {
      setError(prepared.error);
      return;
    }
    await api(`/api/scan-pairs/${encodeURIComponent(token || "")}`, { method: "POST", body: JSON.stringify({ code: prepared.code }) });
    setDone(prepared.code);
    setCamera(false);
  }
  return (
    <Page kicker="Barcode" title="Send to the desk" note="This only sends the barcode. It does not open a patient, dispense, or change stock.">
      {done ? <p>Sent {done}. You can close this page.</p> : (
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <div className="p-4">
            {error && <p className="text-[#c47b12]">{error}</p>}
            <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setCamera(true)}>Scan barcode</button>
            <form className="mt-3 grid gap-2 [&_input]:min-h-10 [&_input]:w-full [&_input]:rounded-[10px] [&_input]:border [&_input]:border-line-strong [&_input]:px-3 [&_label]:grid [&_label]:gap-1.5 [&_label]:text-xs [&_label]:font-semibold [&_label]:text-ink-soft" onSubmit={(e) => { e.preventDefault(); send(manual).catch((err) => setError(err instanceof Error ? err.message : "Could not send")); }}>
              <input aria-label="Barcode" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or type the barcode" />
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="submit">Send to desk</button>
            </form>
          </div>
        </div>
      )}
      {camera && <BarcodeScanner onClose={() => setCamera(false)} onUse={(code) => { send(code).catch((err) => setError(err instanceof Error ? err.message : "Could not send")); }} />}
    </Page>
  );
}

function captureFrame(video: HTMLVideoElement) {
  if (!video.videoWidth) return "";
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  try {
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return "";
  }
}
