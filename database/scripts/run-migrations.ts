import { appDataSource } from '../providers/typeorm-data-source';

(async () => {
  try {
    const dataSource = appDataSource;
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }

    await dataSource.runMigrations();
    console.log('✅ Migrations executed successfully');

    await dataSource.destroy();
  } catch (error) {
    console.error('❌ Failed to run migrations', error);
    process.exit(1);
  }
})();
