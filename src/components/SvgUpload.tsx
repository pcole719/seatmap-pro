import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "./ui/button";

/** Validates that an uploaded file is really an SVG before storing its markup. */
export function SvgUpload({ onSvg }: { onSvg: (svg: string) => void }): JSX.Element {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const handle = async (file: File): Promise<void> => {
    setError(null);
    const isSvg = file.type === "image/svg+xml" || file.name.toLowerCase().endsWith(".svg");
    if (!isSvg) {
      setError("Only .svg files are allowed");
      return;
    }
    const text = await file.text();
    if (!text.includes("<svg")) {
      setError("File does not contain SVG markup");
      return;
    }
    onSvg(text);
  };

  return (
    <div className="mt-2">
      <Button className="w-full" size="sm" onClick={() => ref.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> Upload custom SVG…
      </Button>
      <input
        ref={ref}
        type="file"
        accept=".svg,image/svg+xml"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handle(f);
          e.target.value = "";
        }}
      />
      {error && <div className="mt-1.5 text-[11px] text-red-400">{error}</div>}
    </div>
  );
}

/**
 * Picks a floorplan and hands back a data URI plus its natural size.
 *
 * The image is inlined rather than referenced so the document stays
 * self-contained: an exported venue that pointed at a local file would arrive
 * somewhere else with a hole in it.
 */
export function FloorplanUpload({
  onImage,
}: {
  onImage: (src: string, width: number, height: number) => void;
}): JSX.Element {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  const handle = (file: File): void => {
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError("Could not read that file");
    reader.onload = () => {
      const src = String(reader.result ?? "");
      const probe = new Image();
      probe.onload = () => onImage(src, probe.naturalWidth, probe.naturalHeight);
      probe.onerror = () => setError("That image could not be decoded");
      probe.src = src;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="mt-2">
      <Button className="w-full" size="sm" onClick={() => ref.current?.click()}>
        <Upload className="h-3.5 w-3.5" /> Import floorplan…
      </Button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handle(f);
          e.target.value = "";
        }}
      />
      {error && <div className="mt-1.5 text-[11px] text-destructive">{error}</div>}
    </div>
  );
}
