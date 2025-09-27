import { appDataSource } from '../providers/typeorm-data-source';
import { seedInitialData } from '../seeds/seed-initial-data';

(async () => {
  try {
    const dataSource = appDataSource;
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }

    await seedInitialData(dataSource);
    console.log('✅ Seed data applied successfully');

    await dataSource.destroy();
  } catch (error) {
    console.error('❌ Failed to seed database', error);
    process.exit(1);
  }
})();
