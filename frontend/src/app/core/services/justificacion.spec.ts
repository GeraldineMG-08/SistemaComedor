import { TestBed } from '@angular/core/testing';

import { Justificacion } from './justificacion';

describe('Justificacion', () => {
  let service: Justificacion;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(Justificacion);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
