import * as vendor from './vendor/index.js';

export * from './vendor/index.js';
export const engine = vendor;
export const profile = vendor.arkadiaProfile;
export const tables = vendor.loadDefaultDialects();
export const codec = vendor.createCodec({ tables, profile });
