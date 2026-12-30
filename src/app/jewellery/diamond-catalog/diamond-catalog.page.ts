import { Component, computed, inject, signal } from '@angular/core';
import { DiamondService, catalogError } from '../diamond.service';
import type { DiamondShape, DiamondWeight, Editor, ShapeInput, WeightInput } from '../diamond.models';
import { CatalogFormComponent } from '../catalog-form/catalog-form.component';
import { DiamondPreviewComponent } from '../diamond-preview/diamond-preview.component';
import { ShapeSelectorComponent } from '../shape-selector/shape-selector.component';
import { WeightSelectorComponent } from '../weight-selector/weight-selector.component';

@Component({
  selector: 'app-diamond-catalog',
  imports: [CatalogFormComponent, DiamondPreviewComponent, ShapeSelectorComponent, WeightSelectorComponent],
  templateUrl: './diamond-catalog.page.html',
  styleUrl: './diamond-catalog.page.scss',
})
export class DiamondCatalogPage {
  private readonly api = inject(DiamondService);
  private pendingRefresh?: { shapeId?: number; weightId?: number; preserveDraft: boolean };
  readonly shapes = signal<DiamondShape[]>([]);
  readonly weights = signal<DiamondWeight[]>([]);
  readonly shapeId = signal<number | undefined>(undefined);
  readonly weightId = signal<number | undefined>(undefined);
  readonly shape = computed(() => this.shapes().find((s) => s.id === this.shapeId()));
  readonly weight = computed(() => this.weights().find((w) => w.id === this.weightId()));
  readonly maximum = computed(() => this.weights().reduce((max, w) => Math.max(max, w.carat_hundredths), 1));
  readonly enabled = signal(new Set<number>());
  private saved = new Set<number>();
  readonly dirty = computed(
    () => this.enabled().size !== this.saved.size || [...this.enabled()].some((id) => !this.saved.has(id)),
  );
  readonly loading = signal(false);
  readonly refreshFailed = signal(false);
  readonly saving = signal(false);
  readonly busy = computed(() => this.loading() || this.saving() || this.refreshFailed());
  readonly editor = signal<Editor | undefined>(undefined);
  readonly error = signal('');
  readonly status = signal('');

  constructor() {
    void this.refresh();
  }
  retry() {
    const pending = this.pendingRefresh;
    return this.refresh(pending?.shapeId, pending?.weightId, pending?.preserveDraft ?? this.dirty());
  }
  private async refresh(shapeId = this.shapeId(), weightId = this.weightId(), preserveDraft = false) {
    this.pendingRefresh = { shapeId, weightId, preserveDraft };
    this.loading.set(true);
    this.error.set('');
    try {
      const [shapes, weights] = await Promise.all([this.api.shapes(), this.api.weights()]);
      const selected = shapes.find((s) => s.id === shapeId) ?? shapes[0];
      const preview = weights.find((w) => w.id === weightId) ?? weights[0];
      const links = selected ? await this.api.configured(selected.id) : [];
      this.shapes.set(shapes);
      this.weights.set(weights);
      this.shapeId.set(selected?.id);
      this.weightId.set(preview?.id);
      this.saved = new Set(links.filter((w) => w.combination_active).map((w) => w.id));
      if (!preserveDraft || selected?.id !== shapeId) this.enabled.set(new Set(this.saved));
      else this.enabled.set(new Set(weights.filter((w) => this.enabled().has(w.id)).map((w) => w.id)));
      this.pendingRefresh = undefined;
      this.refreshFailed.set(false);
    } catch (error) {
      this.refreshFailed.set(true);
      this.error.set(catalogError(error));
    } finally {
      this.loading.set(false);
    }
  }
  async select(id: number) {
    if (this.busy() || id === this.shapeId() || (this.dirty() && !confirm('Discard unsaved weight changes?'))) return;
    this.loading.set(true);
    this.status.set('');
    this.error.set('');
    try {
      const links = await this.api.configured(id);
      this.shapeId.set(id);
      this.saved = new Set(links.filter((w) => w.combination_active).map((w) => w.id));
      this.enabled.set(new Set(this.saved));
    } catch (error) {
      this.error.set(catalogError(error));
    } finally {
      this.loading.set(false);
    }
  }
  toggle(id: number) {
    const next = new Set(this.enabled());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.enabled.set(next);
    this.status.set('');
  }
  open(editor: Editor) {
    this.error.set('');
    this.status.set('');
    this.editor.set(editor);
  }
  async save(input?: ShapeInput | WeightInput) {
    if (this.busy()) return;
    const editor = this.editor();
    if (
      editor?.kind === 'shape' &&
      !editor.item &&
      this.dirty() &&
      !confirm('Discard unsaved weight changes and select the new shape?')
    )
      return;
    this.saving.set(true);
    this.error.set('');
    this.status.set('');
    try {
      let shape = this.shapeId(),
        weight = this.weightId();
      if (editor?.kind === 'shape' && input && 'name' in input) {
        shape = (await this.api.saveShape(input, editor.item?.id)).id;
      } else if (editor?.kind === 'weight' && input && 'carat_hundredths' in input) {
        weight = (await this.api.saveWeight(input, editor.item?.id)).id;
      } else if (!editor && shape) {
        await this.api.saveConfiguration(shape, [...this.enabled()]);
      } else return;
      this.editor.set(undefined);
      this.status.set(editor ? 'Catalog saved.' : 'Weight configuration saved.');
      await this.refresh(shape, weight, !!editor && shape === this.shapeId() && this.dirty());
    } catch (error) {
      this.error.set(catalogError(error));
    } finally {
      this.saving.set(false);
    }
  }
}
