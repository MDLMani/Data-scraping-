import { useRef } from 'react';

/**
 * VisionOS Spatial Glass Card with GPU-accelerated pointer/touch 3D tilt,
 * tactile press squash, and dynamic radial specular glare halo.
 */
export default function SpatialGlassCard({
  children,
  className = '',
  interactive = true,
  accentColor = 'rgba(0, 240, 255, 0.16)',
  radiusClass = 'rounded-[24px]',
}) {
  const cardRef = useRef(null);
  const glareRef = useRef(null);
  const rafRef = useRef(null);
  const pressedRef = useRef(false);

  const applyTransform = (rx, ry, scale, gx, gy, glareOpacity) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (cardRef.current) {
        cardRef.current.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) scale(${scale})`;
      }
      if (glareRef.current) {
        glareRef.current.style.opacity = String(glareOpacity);
        glareRef.current.style.background = `radial-gradient(240px circle at ${gx}% ${gy}%, ${accentColor}, transparent 70%)`;
      }
    });
  };

  const handlePointerMove = (e) => {
    if (!interactive || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - ny) * 6;
    const ry = (nx - 0.5) * 6;
    const scale = pressedRef.current ? 0.97 : 1;
    applyTransform(rx, ry, scale, nx * 100, ny * 100, 1);
  };

  const handlePointerDown = (e) => {
    if (!interactive || !cardRef.current) return;
    pressedRef.current = true;
    const rect = cardRef.current.getBoundingClientRect();
    const nx = rect.width ? (e.clientX - rect.left) / rect.width : 0.5;
    const ny = rect.height ? (e.clientY - rect.top) / rect.height : 0.5;
    applyTransform((0.5 - ny) * 5, (nx - 0.5) * 5, 0.97, nx * 100, ny * 100, 1);
  };

  const resetTransform = () => {
    pressedRef.current = false;
    if (!interactive) return;
    applyTransform(0, 0, 1, 50, 50, 0);
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={resetTransform}
      onPointerCancel={resetTransform}
      onPointerLeave={resetTransform}
      style={{
        transition:
          'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: interactive ? 'transform' : 'auto',
      }}
      className={`glass-panel relative overflow-hidden ${radiusClass} ${className}`}
    >
      <div
        ref={glareRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300"
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
}
