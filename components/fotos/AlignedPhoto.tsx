'use client';
/* eslint-disable @next/next/no-img-element */
import React, { useState } from 'react';
import type { Lage } from '../../lib/pose';

interface Props { src: string; alt: string; lage?: Lage | null; style?: React.CSSProperties; onClick?: () => void }

/** Shows a photo cropped as before, or moved so that the body sits at the same place in every photo. */
export default function AlignedPhoto({ src, alt, lage, style, onClick }: Props) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const bereit = lage && size;
  return (
    <div onClick={onClick} style={{ position: 'relative', overflow: 'hidden', background: '#000', ...style }}>
      {/* This box is exactly as high as the frame and centered, so percentages of it are independent of the frame's shape */}
      <div style={bereit ? { position: 'absolute', top: 0, height: '100%', aspectRatio: '1', left: '50%' } : { position: 'absolute', inset: 0 }}>
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={bereit ? {
            position: 'absolute', maxWidth: 'none', display: 'block',
            width: `${lage.k * size.w * 100}%`, height: `${lage.k * size.h * 100}%`,
            left: `${(lage.cx - (lage.k * size.w) / 2) * 100}%`, top: `${(lage.cy - (lage.k * size.h) / 2) * 100}%`,
            transform: `rotate(${lage.winkel}rad)`,
          } : { width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </div>
    </div>
  );
}
