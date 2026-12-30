import { Component, computed, input } from '@angular/core';
import { DiamondIconComponent } from '../diamond-icon/diamond-icon.component';
import type { DiamondShape, DiamondWeight } from '../diamond.models';

@Component({
  selector: 'app-diamond-preview',
  imports: [DiamondIconComponent],
  templateUrl: './diamond-preview.component.html',
  styleUrl: './diamond-preview.component.scss',
})
export class DiamondPreviewComponent {
  readonly shape = input.required<DiamondShape>();
  readonly weight = input<DiamondWeight>();
  readonly maximum = input.required<number>();
  readonly scale = computed(() => Math.cbrt((this.weight()?.carat_hundredths ?? this.maximum()) / this.maximum()));
}
