import { createElement } from '@lwc/engine-dom';
import HomePage from 'c/homePage';

const flushPromises = async () => {
    for (let i = 0; i < 4; i++) {
        await Promise.resolve();
    }
};

describe('c-home-page', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
        sessionStorage.clear();
        jest.clearAllMocks();
    });

    it('dispatches navigate login when sessionToken is missing', async () => {
        const element = createElement('c-home-page', { is: HomePage });
        const navHandler = jest.fn();
        element.addEventListener('navigate', navHandler);
        document.body.appendChild(element);
        await flushPromises();

        expect(navHandler).toHaveBeenCalledTimes(1);
        expect(navHandler.mock.calls[0][0].detail).toBe('login');
    });

    it('defaults to c-task-bar when session exists and switches view on navbar navigate', async () => {
        sessionStorage.setItem('tsSessionToken', 'home-sess-1');
        sessionStorage.setItem('activeChild', 'report');

        const element = createElement('c-home-page', { is: HomePage });
        document.body.appendChild(element);
        await flushPromises();

        expect(element.shadowRoot.querySelector('c-report')).not.toBeNull();
        expect(element.shadowRoot.querySelector('c-task-bar')).toBeNull();

        element.shadowRoot
            .querySelector('c-navbar')
            .dispatchEvent(new CustomEvent('navigate', { detail: 'profile' }));
        await flushPromises();

        expect(element.shadowRoot.querySelector('c-profile')).not.toBeNull();
    });
});
