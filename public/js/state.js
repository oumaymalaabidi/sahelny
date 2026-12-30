export const state = {
  user: null,
  cleanup: null,
  route: null,
};

export function setUser(user) {
  state.user = user;
}

export function clearUser() {
  state.user = null;
}
