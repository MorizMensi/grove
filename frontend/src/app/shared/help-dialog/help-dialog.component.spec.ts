import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { HelpDialogComponent } from './help-dialog.component';

describe('HelpDialogComponent', () => {
  let fixture: ComponentFixture<HelpDialogComponent>;
  let component: HelpDialogComponent;
  const closes: number[] = [];

  beforeEach(() => {
    closes.length = 0;
    TestBed.configureTestingModule({
      imports: [HelpDialogComponent],
      // md-node → dl-node injects ActivatedRoute for in-page anchors.
      providers: [{ provide: ActivatedRoute, useValue: { snapshot: { url: [] } } }],
    });
    fixture = TestBed.createComponent(HelpDialogComponent);
    fixture.componentRef.setInput('markdown', '# Hi\n\nfoo');
    component = fixture.componentInstance;
    component.closed.subscribe(() => closes.push(1));
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  it('renders the heading and an md-node', () => {
    const dialog = fixture.nativeElement.querySelector('.dialog') as HTMLElement;
    expect(dialog.querySelector('.title')?.textContent).toContain('Keyboard shortcuts');
    expect(dialog.querySelector('md-node')).toBeTruthy();
  });

  it('clicking the close button emits closed', () => {
    const close = fixture.nativeElement.querySelector('.close') as HTMLButtonElement;
    close.click();
    expect(closes.length).toBe(1);
  });

  it('clicking the backdrop emits closed', () => {
    const backdrop = fixture.nativeElement.querySelector('.backdrop') as HTMLElement;
    backdrop.click();
    expect(closes.length).toBe(1);
  });

  it('clicking the dialog body does not emit closed', () => {
    const dialog = fixture.nativeElement.querySelector('.dialog') as HTMLElement;
    dialog.click();
    expect(closes.length).toBe(0);
  });

  it('Escape emits closed', () => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(event);
    expect(closes.length).toBe(1);
  });
});
