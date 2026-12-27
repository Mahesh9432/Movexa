export default function MovexaLogo({
  dark = false,
  compact = false,
  badge = "",
}) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect
          width="32"
          height="32"
          rx="9"
          fill={dark ? "rgba(255,255,255,0.14)" : "#0A7C72"}
        />
        <path
          d="M7.5 21.5L12.5 11.5L16.5 18.5L20 13.5L24.5 21.5"
          stroke={dark ? "#5EEAD4" : "#FFFFFF"}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="12.5"
          cy="11.5"
          r="1.9"
          fill={dark ? "#FFFFFF" : "#A7F3D0"}
        />
        <circle
          cx="20"
          cy="13.5"
          r="1.9"
          fill={dark ? "#FFFFFF" : "#A7F3D0"}
        />
      </svg>

      {!compact && (
        <span className="flex items-baseline gap-2">
          <span
            className={`font-bold text-[15px] tracking-tight ${
              dark ? "text-white" : "text-[#0F2742]"
            }`}
            style={{ fontFamily: "var(--font-display)" }}
          >
            Movexa
          </span>
          {badge && (
            <span
              className={`text-[10px] font-bold uppercase tracking-widest ${
                dark ? "text-teal-200/80" : "text-[#7C8EA1]"
              }`}
            >
              {badge}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
