export default function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden className="shrink-0 rounded-lg shadow-sm">
      <rect width="512" height="512" rx="112" fill="#059669" />
      <path d="M104 318C150 222 214 206 256 290C298 206 362 222 408 318" fill="none" stroke="#fff" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
