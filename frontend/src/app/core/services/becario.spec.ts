import { TestBed } from '@angular/core/testing';

import { Becario } from './becario';

describe('Becario', () => {
  let service: Becario;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(Becario);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
