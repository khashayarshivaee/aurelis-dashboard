import { Component, input, output } from '@angular/core';
import { DiamondIconComponent } from '../diamond-icon/diamond-icon.component';
import type { DiamondShape } from '../diamond.models';

@Component({
  selector: 'app-shape-selector',
  imports: [DiamondIconComponent],
  templateUrl: './shape-selector.component.html',
  styleUrl: './shape-selector.component.scss',
})
export class ShapeSelectorComponent {
  readonly shapes = input.required<DiamondShape[]>();
  readonly selected = input<number>();
  readonly busy = input(false);
  readonly selectShape = output<number>();
}
