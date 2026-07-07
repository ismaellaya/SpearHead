export default function Loading() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#0a0a0f',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
      }}
    >
      <style>{`
        @keyframes spear-scan {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
        @keyframes spear-pulse {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0.4; }
        }
        @keyframes spear-blink {
          0%, 100% { opacity: 1; }
          49%       { opacity: 1; }
          50%       { opacity: 0; }
        }
        @keyframes spear-fade-in {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Logo mark + wordmark */}
      <div
        style={{
          animation: 'spear-fade-in 0.4s ease both',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '36px',
        }}
      >
        <svg width="40" height="40" viewBox="0 0 28 28" fill="none">
          <polygon points="14,2 26,24 2,24" fill="none" stroke="#ff4444" strokeWidth="2" />
          <polygon points="14,8 21,22 7,22" fill="#ff4444" opacity="0.6" />
        </svg>
        <div>
          <div
            style={{
              fontFamily: 'system-ui, sans-serif',
              fontSize: '20px',
              fontWeight: 700,
              letterSpacing: '0.05em',
              color: '#f5f5f7',
              lineHeight: 1.1,
              userSelect: 'none',
            }}
          >
            SPEAR<span style={{ color: '#ff4444', textShadow: '0 0 10px rgba(255,68,68,0.6)' }}>HEAD</span>
          </div>
          <div
            style={{
              fontFamily: 'monospace',
              fontSize: '10px',
              color: 'rgba(134,134,139,0.7)',
              letterSpacing: '0.08em',
              userSelect: 'none',
            }}
          >
            Offensive Security Dashboard
          </div>
        </div>
      </div>

      {/* Progress bar track */}
      <div
        style={{
          animation: 'spear-fade-in 0.4s ease 0.2s both',
          width: '180px',
          height: '2px',
          background: 'rgba(255,255,255,0.06)',
          borderRadius: '1px',
          overflow: 'hidden',
          marginBottom: '20px',
          position: 'relative',
        }}
      >
        {/* Scanning light */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '40%',
            height: '100%',
            background: 'linear-gradient(90deg, transparent, #ff4444, transparent)',
            animation: 'spear-scan 1.4s cubic-bezier(0.4,0,0.6,1) infinite',
          }}
        />
      </div>

      {/* Status text */}
      <div
        style={{
          animation: 'spear-fade-in 0.4s ease 0.3s both',
          fontFamily: 'monospace',
          fontSize: '10px',
          letterSpacing: '0.2em',
          color: 'rgba(134,134,139,0.7)',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          userSelect: 'none',
        }}
      >
        INITIALIZING SYSTEMS
        <span style={{ animation: 'spear-blink 1s step-start infinite', color: '#ff4444' }}>_</span>
      </div>
    </div>
  );
}
