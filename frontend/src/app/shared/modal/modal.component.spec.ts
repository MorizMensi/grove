import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component } from '@angular/core';
import { ModalComponent } from './modal.component';

@Component({
  template: `
    <grove-modal
      [labelledBy]="labelId"
      [verticalAlign]="align"
      (closed)="closeCount = closeCount + 1"
    >
      <h2 [id]="labelId">Test modal</h2>
      <button class="primary">First</button>
      <button class="secondary">Second</button>
    </grove-modal>
  `,
  imports: [ModalComponent],
})
class HostComponent {
  readonly labelId = 'modal-test-title';
  align: 'center' | 'top' = 'center';
  closeCount = 0;
}

describe('ModalComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;

  function setup(initialAlign: 'center' | 'top' = 'center'): void {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.align = initialAlign;
    fixture.detectChanges();
  }

  function backdrop(): HTMLElement {
    return fixture.nativeElement.querySelector('.modal-backdrop') as HTMLElement;
  }
  function dialog(): HTMLElement {
    return fixture.nativeElement.querySelector('.modal-dialog') as HTMLElement;
  }
  function dispatchEsc(): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.dispatchEvent(event);
    return event;
  }
  function dispatchTab(shift = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, cancelable: true });
    document.dispatchEvent(event);
    return event;
  }

  afterEach(() => {
    try { fixture?.destroy(); } catch { /* already destroyed */ }
  });

  it('renders backdrop with projected content', () => {
    setup();
    expect(backdrop()).toBeTruthy();
    const d = dialog();
    expect(d).toBeTruthy();
    expect(d.textContent).toContain('Test modal');
    expect(d.querySelector('.primary')).toBeTruthy();
  });

  it('exposes role="dialog", aria-modal, aria-labelledby on the dialog', () => {
    setup();
    const d = dialog();
    expect(d.getAttribute('role')).toBe('dialog');
    expect(d.getAttribute('aria-modal')).toBe('true');
    expect(d.getAttribute('aria-labelledby')).toBe('modal-test-title');
  });

  it('clicking the backdrop emits closed', () => {
    setup();
    backdrop().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(host.closeCount).toBe(1);
  });

  it('clicking inside the dialog does NOT emit closed (event bubbles to backdrop but target check filters it)', () => {
    setup();
    dialog().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(host.closeCount).toBe(0);
  });

  it('pressing Escape emits closed', () => {
    setup();
    dispatchEsc();
    expect(host.closeCount).toBe(1);
  });

  it('Tab from the last focusable wraps to the first', () => {
    setup();
    const first = dialog().querySelector('.primary') as HTMLButtonElement;
    const last = dialog().querySelector('.secondary') as HTMLButtonElement;
    last.focus();
    dispatchTab(false);
    expect(document.activeElement).toBe(first);
  });

  it('Shift+Tab from the first focusable wraps to the last', () => {
    setup();
    const first = dialog().querySelector('.primary') as HTMLButtonElement;
    const last = dialog().querySelector('.secondary') as HTMLButtonElement;
    first.focus();
    dispatchTab(true);
    expect(document.activeElement).toBe(last);
  });

  it('auto-focuses the first focusable on open', async () => {
    setup();
    await Promise.resolve();
    const first = dialog().querySelector('.primary') as HTMLButtonElement;
    expect(document.activeElement).toBe(first);
  });

  it('restores focus to the previously focused element on destroy', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'restore-target';
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    setup();
    await Promise.resolve();
    fixture.destroy();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('only the topmost modal closes on Escape', () => {
    setup();
    @Component({
      template: `<grove-modal (closed)="topClose = topClose + 1"><div>top</div></grove-modal>`,
      imports: [ModalComponent],
    })
    class TopHost {
      topClose = 0;
    }
    const fixture2 = TestBed.createComponent(TopHost);
    fixture2.detectChanges();
    dispatchEsc();
    expect(fixture2.componentInstance.topClose).toBe(1);
    expect(host.closeCount).toBe(0);
    fixture2.destroy();
  });

  it('applies the align-top class when verticalAlign is "top"', () => {
    setup('top');
    expect(backdrop().classList.contains('align-top')).toBe(true);
  });
});
