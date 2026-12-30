export interface CatalogItem {
  id: number;
  sort_order: number;
  is_active: boolean;
}
export interface DiamondShape extends CatalogItem {
  name: string;
  slug: string;
  icon_key: string | null;
}
export interface DiamondWeight extends CatalogItem {
  carat_hundredths: number;
  carat: string;
}
export interface ConfiguredWeight extends DiamondWeight {
  combination_active: boolean;
}
export type ShapeInput = Omit<DiamondShape, 'id' | 'slug'> & { slug?: string };
export type WeightInput = Omit<DiamondWeight, 'id' | 'carat'>;
export type Editor = { kind: 'shape'; item?: DiamondShape } | { kind: 'weight'; item?: DiamondWeight };
