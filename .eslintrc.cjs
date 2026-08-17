module.exports = {
  env: {
    es6: true,
    browser: true,
    node: true,
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  globals: {
    wx: true,
    GameGlobal: true,
    requestAnimationFrame: true,
    cancelAnimationFrame: true,
  },
  rules: {},
};
