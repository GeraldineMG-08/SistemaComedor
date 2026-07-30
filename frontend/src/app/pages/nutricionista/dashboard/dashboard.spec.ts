import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Dashboard } from './dashboard';

describe('Dashboard nutricionista', () => {
  let component: Dashboard;
  let fixture: ComponentFixture<Dashboard>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    fixture = TestBed.createComponent(Dashboard);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('carga el período, los indicadores y gráficos sin interacción', () => {
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/reportes/periodos`).flush([{ value: '2026-07', label: 'Julio 2026' }]);
    httpMock.expectOne(`${component.apiUrl}/reportes/kpis?periodo=2026-07`).flush({ total_menus: 3, total_restricciones: 2, promedio_calorico: 750, total_becarios: 40 });
    httpMock.expectOne(`${component.apiUrl}/reportes/chart-calorias?periodo=2026-07`).flush([{ label: 'Almuerzo', value: 750, color: '#000' }]);
    httpMock.expectOne(`${component.apiUrl}/reportes/chart-restricciones`).flush([{ label: 'Alergia', count: 2, color: '#000' }]);

    expect(component.selectedPeriodo).toBe('2026-07');
    expect(component.kpis.total_menus).toBe(3);
    expect(component.chartCalorias).toHaveLength(1);
    expect(component.loading).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('3');
  });

  it('termina la carga y muestra error si no se obtienen períodos', () => {
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/reportes/periodos`).flush('Error', { status: 500, statusText: 'Server Error' });

    expect(component.loading).toBe(false);
    expect(component.errorCarga).toContain('períodos');
  });

  it('diferencia una respuesta válida sin períodos de una carga en curso', () => {
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/reportes/periodos`).flush([]);

    expect(component.loadingPeriodos).toBe(false);
    expect(component.sinPeriodos).toBe(true);
    expect(component.loading).toBe(false);
  });
});
