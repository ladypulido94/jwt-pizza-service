# 🍕 jwt-pizza-service

![Coverage badge](https://pizza-factory.cs329.click/api/badge/ladyp/jwtpizzaservicecoverage)

Backend service for making JWT pizzas. This service tracks users and franchises and orders pizzas. All order requests are passed to the JWT Pizza Factory where the pizzas are made.

JWTs are used for authentication objects.

## Deployment

In order for the server to work correctly it must be configured by providing a `config.js` file.

```js
module.exports =  {
    // Your JWT secret can be any random string you would like. It just needs to be secret.
   jwtSecret: 'yourjwtsecrethere',
   db: {
   connection: {
      host: '127.0.0.1',
      user: 'root',
      password: 'yourpasswordhere',
      database: 'pizza',
      connectTimeout: 60000,
   },
   listPerPage: 10,
   },
   factory: {
   url: 'https://pizza-factory.cs329.click',
   apiKey: 'yourapikeyhere',
   },
};
```

### Grafana Cloud Logs

The deployment workflow reads `LOGGING_ACCOUNT_ID`, `LOGGING_ENDPOINT_URL`,
and `LOGGING_API_KEY` from GitHub Actions secrets. Use the Loki instance ID,
the full `/loki/api/v1/push` URL, and a token with `logs:write` scope.

For local logging, supply the same three variables to the service process or
add a `logging` object to your local `src/config.js` with `accountId`,
`endpointUrl`, `apiKey`, and `source: 'jwt-pizza-service-dev'`. The
production source is `jwt-pizza-service`.

In Grafana, select the Loki data source and use
`{source="jwt-pizza-service"} | json` in a Logs panel.

## Endpoints

You can get the documentation for all endpoints by making the following request.

```sh
curl localhost:3000/api/docs
```

## Development notes

Start the service on port 3000.

```sh
npm run start
```

Install the required packages.

```sh
npm install express jsonwebtoken mysql2 bcrypt
```

Nodemon is assumed to be installed globally so that you can have hot reloading when debugging.

```sh
npm -g install nodemon
```
