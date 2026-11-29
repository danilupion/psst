/** Client-side navigation: the app routes on pathname and fragment (main.tsx listens for popstate). */
export const navigate = (url: string): void => {
  history.pushState(null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
};
