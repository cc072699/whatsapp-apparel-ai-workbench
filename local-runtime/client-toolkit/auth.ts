export const authClient = {
  logout: async () => {
    window.location.reload();
  },
  login: async () => ({ ok: true }),
  session: {
    signOut: async () => ({ error: null }),
    redirectToLogin: () => {
      window.location.reload();
      return { error: null };
    },
  },
  getUser: async () => ({
    id: 'local-owner',
    userId: 'local-owner',
    user_id: 'local-owner',
    name: '本地外贸业务员',
    email: '',
    avatar: '',
  }),
};
