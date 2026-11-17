/**
 * 视频压缩：不依赖 ffmpeg。
 *
 * 思路：把视频放进 <video> 播一遍，画面缩到目标尺寸画进 canvas，
 * 用 canvas.captureStream() 取视频轨、video.captureStream() 取原始音轨，
 * 合成一条流交给 MediaRecorder 录成 WebM。
 *
 * 代价是「实时」：一段 60 秒的视频大约要 60 秒。
 * 换来的是零依赖、离线可用——本机下载 70MB 的 ffmpeg 反而更慢。
 */

export interface CompressProgress {
  ratio: number;
  seconds: number;
  totalSeconds: number;
}

export interface CompressResult {
  bytes: Uint8Array;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  durationMs: number;
}

function pickMime(): string {
  const candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  for (const type of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)) return type;
  }
  return "video/webm";
}

/** 压缩视频。onProgress 用来更新一句「正在压缩 42%」。 */
export async function compressVideo(
  input: Blob,
  name: string,
  onProgress?: (progress: CompressProgress) => void,
): Promise<CompressResult> {
  const url = URL.createObjectURL(input);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.preload = "auto";
  // 不静音，否则 captureStream 拿不到音轨
  video.muted = false;
  video.volume = 0.0001;

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error("这个视频浏览器解不开，只能原图发送"));
  });

  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const maxWidth = 1280;
  const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
  const width = Math.max(2, Math.round((video.videoWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((video.videoHeight * scale) / 2) * 2);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("拿不到画布");

  const fps = 30;
  const canvasStream = canvas.captureStream(fps);
  const capture = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
  const audioTracks = capture ? capture.call(video).getAudioTracks() : [];
  const mixed = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks]);

  const mimeType = pickMime();
  const bitrate = width >= 1100 ? 2_200_000 : width >= 800 ? 1_500_000 : 900_000;
  const recorder = new MediaRecorder(mixed, { mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: 96_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  let raf = 0;
  const draw = () => {
    if (video.paused || video.ended) return;
    ctx.drawImage(video, 0, 0, width, height);
    if (duration > 0) {
      onProgress?.({
        ratio: Math.min(1, video.currentTime / duration),
        seconds: video.currentTime,
        totalSeconds: duration,
      });
    }
    raf = requestAnimationFrame(draw);
  };

  recorder.start(500);
  await video.play();
  draw();
  await new Promise<void>((resolve) => {
    video.onended = () => resolve();
  });
  cancelAnimationFrame(raf);
  recorder.stop();
  await stopped;
  URL.revokeObjectURL(url);

  const blob = new Blob(chunks, { type: mimeType });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return {
    bytes,
    name: name.replace(/\.[^.]+$/, "") + ".webm",
    mimeType,
    width,
    height,
    durationMs: Math.round(duration * 1000),
  };
}
