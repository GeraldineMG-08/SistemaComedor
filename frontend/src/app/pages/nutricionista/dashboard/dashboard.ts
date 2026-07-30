import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject, Subscription, catchError, finalize, forkJoin, of, takeUntil } from 'rxjs';
import { environment } from '../../../../environments/environment';

@Component({
  selector: 'app-dashboard-nutricionista',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit, OnDestroy {
  apiUrl = environment.apiUrl;
  periodos: any[] = [];
  selectedPeriodo = '';
  kpis: any = {
    total_menus: 0,
    total_restricciones: 0,
    promedio_calorico: 0,
    total_becarios: 0,
    responsable_nombre: '',
    responsable_cargo: ''
  };
  chartCalorias: any[] = [];
  chartRestricciones: any[] = [];

  loading = true;
  loadingPeriodos = true;
  sinPeriodos = false;
  errorCarga = '';

  private readonly destroy$ = new Subject<void>();
  private cargaDashboard?: Subscription;
  private componenteDestruido = false;

  constructor(
    private readonly http: HttpClient,
    private readonly cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.cargarPeriodos();
  }

  ngOnDestroy(): void {
    this.componenteDestruido = true;
    this.cargaDashboard?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  cargarPeriodos(): void {
    this.loading = true;
    this.loadingPeriodos = true;
    this.sinPeriodos = false;
    this.errorCarga = '';

    this.http.get<any[]>(`${this.apiUrl}/reportes/periodos`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          this.periodos = Array.isArray(data) ? data : [];
          this.loadingPeriodos = false;

          if (this.periodos.length === 0) {
            this.selectedPeriodo = '';
            this.sinPeriodos = true;
            this.loading = false;
            this.actualizarVista();
            return;
          }

          this.selectedPeriodo = this.periodos[0].value;
          this.cargarDashboard();
        },
        error: (error) => {
          console.error('Error cargando periodos:', error);
          this.periodos = [];
          this.selectedPeriodo = '';
          this.loadingPeriodos = false;
          this.loading = false;
          this.errorCarga = 'No fue posible cargar los períodos disponibles.';
          this.actualizarVista();
        }
      });
  }

  cargarDashboard(): void {
    if (!this.selectedPeriodo) {
      return;
    }

    this.cargaDashboard?.unsubscribe();
    this.loading = true;
    this.errorCarga = '';

    const errores = new Set<string>();
    const capturarError = <T>(recurso: string) => (error: unknown) => {
      console.error(`Error cargando ${recurso}:`, error);
      errores.add(recurso);
      return of(null as T | null);
    };

    this.cargaDashboard = forkJoin({
      kpis: this.http.get<any>(`${this.apiUrl}/reportes/kpis?periodo=${this.selectedPeriodo}`)
        .pipe(catchError(capturarError<any>('los indicadores'))),
      calorias: this.http.get<any[]>(`${this.apiUrl}/reportes/chart-calorias?periodo=${this.selectedPeriodo}`)
        .pipe(catchError(capturarError<any[]>('el gráfico calórico'))),
      restricciones: this.http.get<any[]>(`${this.apiUrl}/reportes/chart-restricciones`)
        .pipe(catchError(capturarError<any[]>('el gráfico de restricciones')))
    })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.loading = false;
          this.actualizarVista();
        })
      )
      .subscribe(({ kpis, calorias, restricciones }) => {
        if (kpis !== null) this.kpis = kpis;
        if (calorias !== null) this.chartCalorias = Array.isArray(calorias) ? calorias : [];
        if (restricciones !== null) this.chartRestricciones = Array.isArray(restricciones) ? restricciones : [];

        if (errores.size === 3) {
          this.errorCarga = 'No fue posible cargar los datos del dashboard.';
        } else if (errores.size > 0) {
          this.errorCarga = 'Algunos datos del dashboard no pudieron cargarse.';
        }
        this.actualizarVista();
      });
  }

  onPeriodoChange(): void {
    this.cargarDashboard();
  }

  private actualizarVista(): void {
    if (!this.componenteDestruido) {
      this.cdr.detectChanges();
    }
  }

  getMaxCalorias(): number {
    if (this.chartCalorias.length === 0) return 1000;
    const maxVal = Math.max(...this.chartCalorias.map(c => c.value));
    return maxVal > 0 ? maxVal + 200 : 1000;
  }

  getBarHeight(value: number): string {
    return `${(value / this.getMaxCalorias()) * 100}%`;
  }

  getTotalRestriccionesCount(): number {
    return this.chartRestricciones.reduce((acc, curr) => acc + (curr.count || 0), 0);
  }

  getPiePath(index: number): string {
    const total = this.getTotalRestriccionesCount();
    if (total === 0) return '';

    let cumulativePercent = 0;
    for (let i = 0; i < index; i++) {
      cumulativePercent += (this.chartRestricciones[i].count || 0) / total;
    }
    const slicePercent = (this.chartRestricciones[index].count || 0) / total;
    const endPercent = cumulativePercent + slicePercent;
    const startX = Math.cos(2 * Math.PI * cumulativePercent);
    const startY = Math.sin(2 * Math.PI * cumulativePercent);
    const endX = Math.cos(2 * Math.PI * endPercent);
    const endY = Math.sin(2 * Math.PI * endPercent);
    const largeArcFlag = slicePercent > 0.5 ? 1 : 0;

    return `M 0 0 L ${startX} ${startY} A 1 1 0 ${largeArcFlag} 1 ${endX} ${endY} Z`;
  }
}
