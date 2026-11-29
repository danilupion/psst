--
-- PostgreSQL database dump
--

\restrict schema

-- Dumped from database version 19.0 (Debian 19.0-2.pgdg13+1)
-- Dumped by pg_dump version 19.0 (Debian 19.0-2.pgdg13+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: app; Type: SCHEMA; Schema: -; Owner: psst_owner
--

CREATE SCHEMA app;


ALTER SCHEMA app OWNER TO psst_owner;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: envelopes; Type: TABLE; Schema: app; Owner: psst_owner
--

CREATE TABLE app.envelopes (
    id text NOT NULL,
    event_id text NOT NULL,
    giver_id text NOT NULL,
    giver_name text NOT NULL,
    "position" integer NOT NULL,
    iv bytea NOT NULL,
    ciphertext bytea NOT NULL,
    created_at timestamp with time zone NOT NULL,
    CONSTRAINT envelopes_ciphertext_check CHECK ((octet_length(ciphertext) <= 32784)),
    CONSTRAINT envelopes_giver_id_check CHECK ((char_length(giver_id) <= 32)),
    CONSTRAINT envelopes_giver_name_check CHECK (((char_length(giver_name) >= 1) AND (char_length(giver_name) <= 40))),
    CONSTRAINT envelopes_id_check CHECK ((id ~ '^[A-Za-z0-9_-]{22}$'::text)),
    CONSTRAINT envelopes_iv_check CHECK ((octet_length(iv) = 12)),
    CONSTRAINT envelopes_position_check CHECK (("position" >= 0))
);


ALTER TABLE app.envelopes OWNER TO psst_owner;

--
-- Name: events; Type: TABLE; Schema: app; Owner: psst_owner
--

CREATE TABLE app.events (
    id text NOT NULL,
    name text NOT NULL,
    date date,
    budget text,
    notes text,
    config_json jsonb NOT NULL,
    admin_token_hash bytea NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    drawn_version integer,
    created_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone NOT NULL,
    drawn_at timestamp with time zone,
    CONSTRAINT events_admin_token_hash_check CHECK ((octet_length(admin_token_hash) = 32)),
    CONSTRAINT events_budget_check CHECK ((char_length(budget) <= 40)),
    CONSTRAINT events_id_check CHECK ((id ~ '^[A-Za-z0-9_-]{22}$'::text)),
    CONSTRAINT events_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 80))),
    CONSTRAINT events_notes_check CHECK ((char_length(notes) <= 1000)),
    CONSTRAINT events_version_check CHECK ((version > 0))
);


ALTER TABLE app.events OWNER TO psst_owner;

--
-- Name: opens; Type: TABLE; Schema: app; Owner: psst_owner
--

CREATE TABLE app.opens (
    envelope_id text NOT NULL,
    opened_at timestamp with time zone NOT NULL,
    device_label text NOT NULL,
    CONSTRAINT opens_device_label_check CHECK ((char_length(device_label) <= 60))
);


ALTER TABLE app.opens OWNER TO psst_owner;

--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: psst_owner
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


ALTER TABLE public.schema_migrations OWNER TO psst_owner;

--
-- Name: envelopes envelopes_event_id_position_key; Type: CONSTRAINT; Schema: app; Owner: psst_owner
--

ALTER TABLE ONLY app.envelopes
    ADD CONSTRAINT envelopes_event_id_position_key UNIQUE (event_id, "position");


--
-- Name: envelopes envelopes_pkey; Type: CONSTRAINT; Schema: app; Owner: psst_owner
--

ALTER TABLE ONLY app.envelopes
    ADD CONSTRAINT envelopes_pkey PRIMARY KEY (id);


--
-- Name: events events_pkey; Type: CONSTRAINT; Schema: app; Owner: psst_owner
--

ALTER TABLE ONLY app.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: psst_owner
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: events_retention; Type: INDEX; Schema: app; Owner: psst_owner
--

CREATE INDEX events_retention ON app.events USING btree (COALESCE(date, ((updated_at AT TIME ZONE 'UTC'::text))::date));


--
-- Name: opens_envelope; Type: INDEX; Schema: app; Owner: psst_owner
--

CREATE INDEX opens_envelope ON app.opens USING btree (envelope_id, opened_at);


--
-- Name: envelopes envelopes_event_id_fkey; Type: FK CONSTRAINT; Schema: app; Owner: psst_owner
--

ALTER TABLE ONLY app.envelopes
    ADD CONSTRAINT envelopes_event_id_fkey FOREIGN KEY (event_id) REFERENCES app.events(id) ON DELETE CASCADE;


--
-- Name: opens opens_envelope_id_fkey; Type: FK CONSTRAINT; Schema: app; Owner: psst_owner
--

ALTER TABLE ONLY app.opens
    ADD CONSTRAINT opens_envelope_id_fkey FOREIGN KEY (envelope_id) REFERENCES app.envelopes(id) ON DELETE CASCADE;


--
-- Name: SCHEMA app; Type: ACL; Schema: -; Owner: psst_owner
--

GRANT USAGE ON SCHEMA app TO psst_app;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

REVOKE USAGE ON SCHEMA public FROM PUBLIC;


--
-- Name: TABLE envelopes; Type: ACL; Schema: app; Owner: psst_owner
--

GRANT SELECT,INSERT,DELETE ON TABLE app.envelopes TO psst_app;


--
-- Name: TABLE events; Type: ACL; Schema: app; Owner: psst_owner
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE app.events TO psst_app;


--
-- Name: TABLE opens; Type: ACL; Schema: app; Owner: psst_owner
--

GRANT SELECT,INSERT ON TABLE app.opens TO psst_app;


--
-- Name: DEFAULT PRIVILEGES FOR TYPES; Type: DEFAULT ACL; Schema: -; Owner: psst_owner
--

ALTER DEFAULT PRIVILEGES FOR ROLE psst_owner REVOKE ALL ON TYPES FROM PUBLIC;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: -; Owner: psst_owner
--

ALTER DEFAULT PRIVILEGES FOR ROLE psst_owner REVOKE ALL ON FUNCTIONS FROM PUBLIC;


--
-- PostgreSQL database dump complete
--

\unrestrict schema

