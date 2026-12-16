import { createElement } from '@lwc/engine-dom';
import NoAccess from 'c/noAccess';

describe('c-no-access', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
    });

    it('renders desktop-only restriction notice', () => {
        const element = createElement('c-no-access', { is: NoAccess });
        document.body.appendChild(element);

        expect(element.shadowRoot.querySelector('h1').textContent).toBe('Mobile Devices Not Supported');
        expect(element.shadowRoot.querySelector('.subtitle').textContent).toBe('Access Restricted');
    });
});
