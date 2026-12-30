import { Component, input, output } from '@angular/core';
import type { DiamondWeight } from '../diamond.models';

@Component({
  selector: 'app-weight-selector',
  templateUrl: './weight-selector.component.html',
  styleUrl: './weight-selector.component.scss',
})
export class WeightSelectorComponent {
  readonly weights = input.required<DiamondWeight[]>();
  readonly selected = input<number>();
  readonly enabled = input.required<ReadonlySet<number>>();
  readonly busy = input(false);
  readonly preview = output<number>();
  readonly toggle = output<number>();
  readonly edit = output<DiamondWeight>();
}
