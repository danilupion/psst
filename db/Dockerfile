# The migrations image: dbmate plus the migrations, run by the chart's migration Job as the database owner
# (psst_owner). Build context: the repository root. See db/package.json "docker:build".
FROM ghcr.io/amacneil/dbmate:2.39.0@sha256:cf738768465232029c7f74bf0512f8e7d3a50e074ee59dcdc36843b5916b46a4
COPY db/migrations /db/migrations
USER 65534:65534
ENTRYPOINT ["dbmate", "--no-dump-schema", "--migrations-dir", "/db/migrations", "--wait"]
CMD ["up"]
