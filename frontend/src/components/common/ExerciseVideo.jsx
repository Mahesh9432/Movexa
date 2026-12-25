import { ExternalLink, PlayCircle } from "lucide-react";

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{6,15}$/;
const DIRECT_VIDEO_PATTERN = /\.(mp4|webm|ogg|ogv|mov)$/i;

function getSafeVideoSource(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;

  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/^m\./, "");

  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0];
    if (id && YOUTUBE_ID_PATTERN.test(id)) {
      return {
        kind: "iframe",
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        href: parsed.toString(),
      };
    }
  }

  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const id =
      parsed.pathname === "/watch"
        ? parsed.searchParams.get("v")
        : parsed.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/)?.[1] ||
          null;

    if (id && YOUTUBE_ID_PATTERN.test(id)) {
      return {
        kind: "iframe",
        embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
        href: parsed.toString(),
      };
    }
  }

  if (host === "vimeo.com") {
    const match = parsed.pathname.match(/^\/(\d+)(?:\/|$)/);
    if (match?.[1]) {
      return {
        kind: "iframe",
        embedUrl: `https://player.vimeo.com/video/${match[1]}`,
        href: parsed.toString(),
      };
    }
  }

  if (host === "player.vimeo.com") {
    const match = parsed.pathname.match(/^\/video\/(\d+)(?:\/|$)/);
    if (match?.[1]) {
      return {
        kind: "iframe",
        embedUrl: `https://player.vimeo.com/video/${match[1]}`,
        href: parsed.toString(),
      };
    }
  }

  if (DIRECT_VIDEO_PATTERN.test(parsed.pathname)) {
    return {
      kind: "video",
      src: parsed.toString(),
      href: parsed.toString(),
    };
  }

  return {
    kind: "link",
    href: parsed.toString(),
  };
}

export default function ExerciseVideo({
  videoUrl,
  title = "Exercise demo video",
  label = "Demo Video",
  compact = false,
}) {
  const source = getSafeVideoSource(videoUrl);

  if (!source) return null;

  return (
    <div className="space-y-2">
      {label && (
        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
          {label}
        </p>
      )}

      {source.kind === "iframe" && (
        <div
          className={`w-full overflow-hidden rounded-xl border border-[#D9E3ED] bg-black ${
            compact ? "max-w-md" : ""
          }`}
        >
          <div className="relative aspect-video w-full">
            <iframe
              src={source.embedUrl}
              title={title}
              className="absolute inset-0 h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </div>
      )}

      {source.kind === "video" && (
        <video
          controls
          preload="metadata"
          src={source.src}
          className={`w-full rounded-xl border border-[#D9E3ED] bg-black ${
            compact ? "max-h-52 max-w-md" : "max-h-80"
          }`}
        >
          Your browser does not support embedded video playback.
        </video>
      )}

      {source.kind === "link" && (
        <a
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl border border-[#D9E3ED] bg-[#F4F7FB] px-4 py-2.5 text-xs font-semibold text-[#087F73] hover:bg-[#EAF1F8]"
        >
          <PlayCircle size={16} />
          Watch Exercise Video
          <ExternalLink size={13} />
        </a>
      )}

      {source.kind !== "link" && (
        <a
          href={source.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F73] hover:underline"
        >
          Open video in new tab
          <ExternalLink size={11} />
        </a>
      )}
    </div>
  );
}