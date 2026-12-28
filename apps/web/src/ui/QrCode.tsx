import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

export function QrCode({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (qr.isDark(row, column)) d += `M${column + 4} ${row + 4}h1v1h-1z`;
      }
    }
    // Scanners need four light modules around the code.
    return { path: d, size: count + 8 };
  }, [text]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="h-44 w-44 shrink-0 rounded-xl border border-border bg-white"
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code that joins this room"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
