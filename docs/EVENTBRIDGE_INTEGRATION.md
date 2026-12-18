# Amazon EventBridge Integration

## Implemented
- EventBridge PutEvents adapter
- Transactional SQLite event outbox
- Event relay and retry handling
- Command-line tool with safe dry-run mode

## Verification
- 68 backend tests passed
- API-to-EventBridge workflow tested with simulated AWS responses
- Existing relief operations preserved

## Local usage
From the backend virtual environment:

python -m app.eventbridge_cli

The default mode does not send events to AWS.

## Live AWS setup
- Configure authorized AWS credentials
- Create an EventBridge event bus
- Grant scoped events:DescribeEventBus and events:PutEvents permissions

python -m app.eventbridge_cli --send --bus YOUR_BUS_NAME

## Limitations
- Live AWS publishing is not yet verified
- Run only one relay worker
- Do not reset demo data while publishing
- Demo reset discards unpublished events
- Duplicate delivery is possible; consumers must deduplicate by eventId
- Automatic scheduling and Lambda consumers remain pending
- Use synthetic demonstration data only
