import type {
  AnyNode,
  Block,
  Camera,
  LabelKind,
  LabelNode,
  SeatNode,
  SeatShape,
  SeatmapDocument,
  ZoneNode,
  FurnitureNode,
  FurnitureKind,
} from "./index";

export const DOC_VERSION = "1.1";

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function alphaLabel(index: number): string {
  let s = "";
  let i = index + 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = LETTERS[m] + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

export interface SeatInit {
  x: number;
  y: number;
  size?: number;
  shape?: SeatShape;
  label?: string;
  row?: string;
  column?: string;
  rowId?: string;
  columnId?: string;
  category?: string;
  accessible?: boolean;
}

export function createSeat(init: SeatInit): SeatNode {
  const size = init.size ?? 18;
  return {
    id: uid("seat"),
    type: "seat",
    x: init.x,
    y: init.y,
    width: size,
    height: size,
    rotation: 0,
    locked: false,
    visible: true,
    zIndex: 0,
    label: init.label ?? "S",
    rowId: init.rowId ?? uid("row"),
    columnId: init.columnId ?? uid("col"),
    row: init.row ?? "A",
    column: init.column ?? "1",
    shape: init.shape ?? "circle",
    status: "available",
    metadata: { accessible: init.accessible ?? false, category: init.category },
  };
}

export interface LabelInit {
  x: number;
  y: number;
  text: string;
  kind: LabelKind;
  refId: string;
}

export function createLabel(init: LabelInit): LabelNode {
  return {
    id: uid("label"),
    type: "label",
    x: init.x,
    y: init.y,
    width: 22,
    height: 16,
    rotation: 0,
    locked: false,
    visible: true,
    zIndex: 1,
    text: init.text,
    kind: init.kind,
    refId: init.refId,
  };
}

export function createBlockFromBounds(
  name: string,
  bounds: { x: number; y: number; width: number; height: number },
  nodeIds: string[],
): Block {
  return {
    id: uid("block"),
    name,
    nodeIds,
    shape: "roundedRectangle",
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    rotation: 0,
    locked: false,
    visible: true,
    zIndex: 0,
    style: { border: "#4c9aff", fill: "rgba(76,154,255,0.06)" },
  };
}

export interface ZoneInit {
  x: number;
  y: number;
  width?: number;
  height?: number;
  name?: string;
  capacity?: number;
}

export function createZone(init: ZoneInit): ZoneNode {
  return {
    id: uid("zone"),
    type: "zone",
    x: init.x,
    y: init.y,
    width: init.width ?? 220,
    height: init.height ?? 140,
    rotation: 0,
    locked: false,
    visible: true,
    zIndex: 0,
    name: init.name ?? "Standing",
    capacity: Math.max(0, Math.floor(init.capacity ?? 100)),
    shape: "roundedRectangle",
  };
}

const FURNITURE_SIZE: Record<FurnitureKind, [number, number]> = {
  stage: [320, 90],
  aisle: [40, 240],
  stairs: [60, 120],
  entrance: [80, 30],
  exit: [80, 30],
  barrier: [200, 12],
  restroom: [70, 60],
  bar: [140, 50],
};

const FURNITURE_LABEL: Record<FurnitureKind, string> = {
  stage: "Stage",
  aisle: "Aisle",
  stairs: "Stairs",
  entrance: "Entrance",
  exit: "Exit",
  barrier: "Barrier",
  restroom: "WC",
  bar: "Bar",
};

export function createFurniture(kind: FurnitureKind, x: number, y: number): FurnitureNode {
  const [width, height] = FURNITURE_SIZE[kind];
  return {
    id: uid("furn"),
    type: "furniture",
    x,
    y,
    width,
    height,
    rotation: 0,
    locked: false,
    visible: true,
    zIndex: 0,
    kind,
    label: FURNITURE_LABEL[kind],
  };
}

export function defaultCamera(): Camera {
  return { x: 0, y: 0, zoom: 1 };
}

export function createDocument(name = "Untitled Venue"): SeatmapDocument {
  const now = new Date().toISOString();
  return {
    version: DOC_VERSION,
    name,
    blocks: [],
    nodes: [] as AnyNode[],
    camera: defaultCamera(),
    metadata: { createdAt: now, updatedAt: now },
  };
}
