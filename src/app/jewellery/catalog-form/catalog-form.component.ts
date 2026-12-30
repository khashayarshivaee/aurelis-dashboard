import { AfterViewInit, Component, ElementRef, input, output, viewChild } from '@angular/core';
import type { Editor, ShapeInput, WeightInput } from '../diamond.models';

export function hundredths(value: string): number | undefined {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return;
  const [whole, fraction = ''] = value.split('.');
  const amount = Number(whole + fraction.padEnd(2, '0'));
  return amount > 0 && amount <= 2147483647 ? amount : undefined;
}

@Component({
  selector: 'app-catalog-form',
  templateUrl: './catalog-form.component.html',
  styleUrl: './catalog-form.component.scss',
})
export class CatalogFormComponent implements AfterViewInit {
  readonly editor = input.required<Editor>();
  readonly busy = input(false);
  readonly error = input('');
  readonly cancel = output<void>();
  readonly saveShape = output<ShapeInput>();
  readonly saveWeight = output<WeightInput>();
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  ngAfterViewInit() {
    this.dialog().nativeElement.showModal();
  }
  submit(event: SubmitEvent) {
    event.preventDefault();
    if (this.busy()) return;
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const item = this.editor();
    const is_active = data.has('active');
    const common = { is_active, sort_order: Number(data.get('order')) };
    if (item.item?.is_active && !is_active && !confirm('Deactivate this ' + item.kind + ' across the catalog?')) return;
    if (item.kind === 'shape') {
      const name = String(data.get('name')).trim();
      const icon_key = String(data.get('icon')).trim() || null;
      const slug = String(data.get('slug')).trim();
      this.saveShape.emit({ ...common, name, icon_key, ...(item.item ? {} : { slug }) });
    } else {
      const carat_hundredths = hundredths(String(data.get('carat')).trim());
      if (!carat_hundredths) {
        const field = form.elements.namedItem('carat') as HTMLInputElement;
        field.setCustomValidity('Use 0.01 to 21474836.47 ct with up to two decimal places.');
        field.reportValidity();
        return;
      }
      this.saveWeight.emit({ ...common, carat_hundredths });
    }
  }
}
