/** Resolves once the first page's code has loaded, so it renders at once instead of its loading screen. */
export const routerReady = (router) =>
  new Promise((resolve) => {
    if (router.state.initialized) return resolve()
    const stop = router.subscribe((state) => {
      if (!state.initialized) return
      stop()
      resolve()
    })
  })
