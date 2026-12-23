/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone UTC
 *
 * The server render: Vercel runs in UTC.
 */
import { describeSubscriptionNoticeInClinicTime } from './subscription-notifications-hydration.shared';

describeSubscriptionNoticeInClinicTime(0);
