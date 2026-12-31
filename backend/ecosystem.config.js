// PM2 process definition used on the app server.
module.exports = {
  apps: [
    {
      name: 'feedback-api',
      script: 'src/index.js',
      cwd: __dirname,
      instances: 1,
      autorestart: true,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
