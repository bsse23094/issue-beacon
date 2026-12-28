import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();
  });

  it('creates the application shell without invisible duplicate issue requests', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.title).toEqual('GitHub Issue Explorer');
    expect(fixture.nativeElement.querySelector('router-outlet')).toBeTruthy();
    const http = TestBed.inject(HttpTestingController);
    http.expectNone(req => req.url.startsWith('https://api.github.com'));
    http.verify();
    fixture.destroy();
  });
});
