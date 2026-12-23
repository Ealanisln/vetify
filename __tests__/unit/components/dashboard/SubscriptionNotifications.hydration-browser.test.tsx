/**
 * @jest-environment ./__tests__/utils/jsdom-timezone-environment.cjs
 * @timezone America/Mexico_City
 *
 * The hydrated render: the clinic's browser, behind UTC.
 */
import { describeSubscriptionNoticeInClinicTime } from './subscription-notifications-hydration.shared';

describeSubscriptionNoticeInClinicTime(360);
