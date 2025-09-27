import { appDataSource } from '../providers/typeorm-data-source';

(async () => {
  try {
    const dataSource = appDataSource;
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }

    await dataSource.undoLastMigration();
    console.log('✅ Last migration reverted successfully');

    await dataSource.destroy();
  } catch (error) {
    console.error('❌ Failed to revert migration', error);
    process.exit(1);
  }
})();
