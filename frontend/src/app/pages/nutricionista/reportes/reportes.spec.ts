import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Reportes } from './reportes';

describe('Reportes', () => {
  let component: Reportes;
  let fixture: ComponentFixture<Reportes>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reportes],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    fixture = TestBed.createComponent(Reportes);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('carga período, métricas, gráficos y tabla inicial sin interacción', () => {
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/reportes/periodos`).flush([{ value: '2026-07', label: 'Julio 2026' }]);
    httpMock.expectOne(`${component.apiUrl}/reportes/kpis?periodo=2026-07`).flush({ total_menus: 8, total_restricciones: 2, promedio_calorico: 720 });
    httpMock.expectOne(`${component.apiUrl}/reportes/chart-calorias?periodo=2026-07`).flush([{ label: 'Desayuno', value: 400, color: '#000' }]);
    httpMock.expectOne(`${component.apiUrl}/reportes/chart-restricciones`).flush([{ label: 'Alergia', count: 2, color: '#000' }]);
    httpMock.expectOne(`${component.apiUrl}/reportes/tabla-menus?periodo=2026-07`).flush([{ fecha: '2026-07-01' }]);

    expect(component.selectedMonth).toBe('2026-07');
    expect(component.kpiData.total_menus).toBe(8);
    expect(component.chartData).toHaveLength(1);
    expect(component.tableData).toHaveLength(1);
    expect(component.loading).toBe(false);
  });

  it('muestra un error y finaliza la carga cuando falla el catálogo de períodos', () => {
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/reportes/periodos`).flush('Error', { status: 500, statusText: 'Server Error' });

    expect(component.loading).toBe(false);
    expect(component.errorCarga).toContain('períodos');
  });
});
