import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import Swal from 'sweetalert2';

import { Restricciones } from './restricciones';

describe('Restricciones', () => {
  let component: Restricciones;
  let fixture: ComponentFixture<Restricciones>;
  let httpMock: HttpTestingController;
  let urlCounter = 0;

  const crearPdf = (nombre = 'sustento.pdf', contenido = '%PDF-prueba') =>
    new File([contenido], nombre, { type: 'application/pdf' });

  const completarFormulario = () => {
    component.formIdBecario = 8;
    component.formTipo = 1;
    component.formAlimentos = 'Mani';
    component.formInicio = '2026-01-01';
    component.formTermino = '2026-12-31';
  };

  beforeEach(async () => {
    urlCounter = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:restricciones-${++urlCounter}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);

    await TestBed.configureTestingModule({
      imports: [Restricciones],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(Restricciones);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    httpMock.expectOne(`${component.apiUrl}/restricciones/tipos`).flush([]);
    httpMock.expectOne(`${component.apiUrl}/restricciones/listar`).flush([]);
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
    vi.restoreAllMocks();
  });

  it('mantiene estable la URL segura al editar campos del formulario', () => {
    component.onFileSelected({ target: { files: [crearPdf()], value: '' } });
    const referenciaInicial = component.selectedFileSafeUrl;

    component.formAlimentos = 'Mani y lactosa';
    component.formInicio = '2026-02-01';
    component.formTermino = '2026-12-30';

    expect(component.selectedFileSafeUrl).toBe(referenciaInicial);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('puebla el listado y los filtros iniciales sin escribir en la búsqueda', () => {
    component.loadData();
    const solicitud = httpMock.expectOne(`${component.apiUrl}/restricciones/listar`);
    solicitud.flush([crearRestriccionConDocumento()]);

    expect(component.allRestrictions).toHaveLength(1);
    expect(component.filteredRestrictions).toHaveLength(1);
    expect(component.cargandoListado).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Ana Prueba');
  });

  it('trata un espacio como búsqueda vacía y no realiza otro GET', () => {
    component.allRestrictions = [crearRestriccionConDocumento()];
    component.searchText = ' ';
    component.applyFilters();

    expect(component.filteredRestrictions).toHaveLength(1);
    httpMock.expectNone(`${component.apiUrl}/restricciones/listar`);
  });

  it('finaliza el loader y muestra el estado de error del listado', () => {
    component.loadData();
    httpMock.expectOne(`${component.apiUrl}/restricciones/listar`)
      .flush('Error', { status: 500, statusText: 'Server Error' });

    expect(component.cargandoListado).toBe(false);
    expect(component.errorListado).toContain('No fue posible');
  });

  it('acepta solo PDF de hasta 3 MB y prepara su vista', () => {
    const inputPdf = { files: [crearPdf('certificado.pdf')], value: '' };
    component.onFileSelected({ target: inputPdf });

    expect(component.selectedFile?.name).toBe('certificado.pdf');
    expect(component.selectedFileType).toBe('application/pdf');
    expect(component.selectedFileUrl).toBe('blob:restricciones-1');
    expect(component.selectedFileSafeUrl).not.toBeNull();

    component.onFileSelected({ target: { files: [new File(['x'], 'nota.txt', { type: 'text/plain' })], value: 'x' } });
    component.onFileSelected({ target: { files: [crearPdf('grande.pdf', 'x'.repeat(component.MAX_PDF_SIZE + 1))], value: 'x' } });

    expect(component.selectedFile?.name).toBe('certificado.pdf');
    expect(Swal.fire).toHaveBeenCalledTimes(2);
  });

  it('envia el PDF con la clave multipart archivo', () => {
    completarFormulario();
    const archivo = crearPdf();
    component.onFileSelected({ target: { files: [archivo], value: '' } });
    component.saveData();

    const solicitud = httpMock.expectOne(`${component.apiUrl}/restricciones/guardar`);
    expect(solicitud.request.method).toBe('POST');
    expect((solicitud.request.body as FormData).get('archivo')).toBe(archivo);
    solicitud.flush({ success: false });

    expect(component.mainModalOpen).toBe(false);
    expect(component.selectedFile).toBe(archivo);
  });

  it('cierra el modal, limpia la vista y recarga el listado al confirmar el guardado', () => {
    completarFormulario();
    component.mainModalOpen = true;
    component.onFileSelected({ target: { files: [crearPdf()], value: '' } });
    component.saveData();

    const solicitud = httpMock.expectOne(`${component.apiUrl}/restricciones/guardar`);
    expect(component.guardando).toBe(true);
    solicitud.flush({ success: true, id: 23, id_archivo_sustento: 6 });

    httpMock.expectOne(`${component.apiUrl}/restricciones/listar`).flush([]);
    expect(component.mainModalOpen).toBe(false);
    expect(component.selectedFile).toBeNull();
    expect(component.guardando).toBe(false);
  });

  it('conserva el modal y los datos ante una respuesta 2xx sin success true', () => {
    completarFormulario();
    component.mainModalOpen = true;
    const archivo = crearPdf();
    component.onFileSelected({ target: { files: [archivo], value: '' } });
    component.saveData();

    httpMock.expectOne(`${component.apiUrl}/restricciones/guardar`).flush({ mensaje: 'sin contrato' });

    expect(component.mainModalOpen).toBe(true);
    expect(component.selectedFile).toBe(archivo);
    expect(component.formAlimentos).toBe('Mani');
    expect(component.guardando).toBe(false);
  });

  it('carga el PDF protegido al abrir Ver y conserva una URL segura estable', () => {
    const item = {
      id: 23, id_becario: 8, id_tipo_restriccion: 1, alimentos_restringidos: 'Mani',
      fecha_inicio: '2026-01-01', fecha_termino: '2026-12-31', ruta_sustento: null,
      id_archivo_sustento: 6, nombre_archivo_sustento: 'certificado.pdf', mime_archivo_sustento: 'application/pdf',
      archivo_activo: true, estado: 'activo' as const, nombre_completo: 'Ana Prueba',
      codigo_universitario: '20260001', nombre_escuela: 'Ingenieria', nombre_tipo: 'Alergia'
    };

    component.openModal('view', item);
    const solicitud = httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`);
    solicitud.flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));

    const referencia = component.selectedFileSafeUrl;
    component.formAlimentos = 'Cambio sin recarga';
    expect(component.selectedFileSafeUrl).toBe(referencia);
    expect(component.isPdf()).toBe(true);
    expect(component.cargandoDocumento).toBe(false);
  });

  it('muestra error de documento y no deja un iframe roto cuando el GET falla', () => {
    const item = {
      id: 23, id_becario: 8, id_tipo_restriccion: 1, alimentos_restringidos: 'Mani',
      fecha_inicio: '2026-01-01', fecha_termino: '2026-12-31', ruta_sustento: null,
      id_archivo_sustento: 6, nombre_archivo_sustento: 'certificado.pdf', mime_archivo_sustento: 'application/pdf',
      archivo_activo: true, estado: 'activo' as const, nombre_completo: 'Ana Prueba',
      codigo_universitario: '20260001', nombre_escuela: 'Ingenieria', nombre_tipo: 'Alergia'
    };

    component.openModal('view', item);
    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`).flush('No encontrado', { status: 404, statusText: 'Not Found' });

    expect(component.errorDocumento).toContain('no fue encontrado');
    expect(component.selectedFileSafeUrl).toBeNull();
    expect(component.cargandoDocumento).toBe(false);
  });

  it('abre el modal y muestra el loader antes de resolver una única solicitud', () => {
    const item = crearRestriccionConDocumento();

    component.openModal('view', item);

    expect(component.mainModalOpen).toBe(true);
    expect(component.cargandoDocumento).toBe(true);
    const solicitud = httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`);
    expect(solicitud.request.method).toBe('GET');
    solicitud.flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));
  });

  it('retira el loader y crea el iframe sin requerir el evento load', () => {
    component.openModal('view', crearRestriccionConDocumento());
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Cargando documento...');

    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`)
      .flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Cargando documento...');
    expect(fixture.nativeElement.querySelector('iframe')).not.toBeNull();
  });

  it('muestra error y no crea iframe cuando el Blob está vacío', () => {
    component.openModal('view', crearRestriccionConDocumento());
    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`)
      .flush(new Blob([], { type: 'application/pdf' }));

    expect(component.cargandoDocumento).toBe(false);
    expect(component.errorDocumento).toContain('vacío');
    expect(component.selectedFileSafeUrl).toBeNull();
  });

  it('revoca la Blob URL y limpia el estado al cerrar el modal', () => {
    component.openModal('view', crearRestriccionConDocumento());
    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`)
      .flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));

    component.closeModal();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:restricciones-1');
    expect(component.mainModalOpen).toBe(false);
    expect(component.selectedFileUrl).toBeNull();
    expect(component.selectedFileSafeUrl).toBeNull();
  });

  it('vuelve a cargar y muestra una nueva Blob URL al reabrir el modal', () => {
    const item = crearRestriccionConDocumento();
    component.openModal('view', item);
    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`)
      .flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));
    component.closeModal();

    component.openModal('view', item);
    expect(component.cargandoDocumento).toBe(true);
    httpMock.expectOne(`${component.apiUrl}/documentos/6/ver`)
      .flush(new Blob(['%PDF-prueba'], { type: 'application/pdf' }));

    expect(component.selectedFileUrl).toBe('blob:restricciones-2');
    expect(component.selectedFileSafeUrl).not.toBeNull();
  });

  function crearRestriccionConDocumento() {
    return {
      id: 23, id_becario: 8, id_tipo_restriccion: 1, alimentos_restringidos: 'Mani',
      fecha_inicio: '2026-01-01', fecha_termino: '2026-12-31', ruta_sustento: null,
      id_archivo_sustento: 6, nombre_archivo_sustento: 'certificado.pdf', mime_archivo_sustento: 'application/pdf',
      archivo_activo: true, estado: 'activo' as const, nombre_completo: 'Ana Prueba',
      codigo_universitario: '20260001', nombre_escuela: 'Ingenieria', nombre_tipo: 'Alergia'
    };
  }
});
