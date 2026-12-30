import { Component, computed, input } from '@angular/core';
import { geometry } from './geometry';

@Component({
  selector: 'app-diamond-icon',
  templateUrl: './diamond-icon.component.html',
  styleUrl: './diamond-icon.component.scss',
})
export class DiamondIconComponent {
  readonly slug = input.required<string>();
  readonly facets = computed(() => geometry.get(this.slug()));
}
