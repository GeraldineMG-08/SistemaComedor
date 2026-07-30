import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GestionarMenus } from './gestionar-menus';

describe('GestionarMenus', () => {
  let component: GestionarMenus;
  let fixture: ComponentFixture<GestionarMenus>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GestionarMenus],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
    fixture = TestBed.createComponent(GestionarMenus);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('carga automáticamente el calendario y el detalle del día seleccionado', () => {
    fixture.detectChanges();
    const mes = `${component.currentDate.getFullYear()}-${String(component.currentDate.getMonth() + 1).padStart(2, '0')}`;
    httpMock.expectOne(`${component.apiUrl}/menu/calendar-status?month=${mes}`).flush({ success: true, data: { '2026-07-01': 'publicado' } });
    httpMock.expectOne(`${component.apiUrl}/menu/detail?date=${component.formatDate(component.selectedDate)}`).flush({ success: true, data: { fecha: component.formatDate(component.selectedDate), estado: 'publicado' } });

    expect(component.daysInMonth.length).toBeGreaterThan(27);
    expect(component.menuData['2026-07-01']).toBe('publicado');
    expect(component.currentMenuDetail?.estado).toBe('publicado');
    expect(component.loadingDetails).toBe(false);
  });

  it('finaliza el loader y expone un error cuando falla el detalle', () => {
    fixture.detectChanges();
    const mes = `${component.currentDate.getFullYear()}-${String(component.currentDate.getMonth() + 1).padStart(2, '0')}`;
    httpMock.expectOne(`${component.apiUrl}/menu/calendar-status?month=${mes}`).flush({ success: true, data: {} });
    httpMock.expectOne(`${component.apiUrl}/menu/detail?date=${component.formatDate(component.selectedDate)}`)
      .flush('Error', { status: 500, statusText: 'Server Error' });

    expect(component.loadingDetails).toBe(false);
    expect(component.errorDetails).toContain('No fue posible');
  });
});
