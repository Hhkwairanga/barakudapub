# Hestia proxy template; HTTP serves only ACME until TLS is provisioned.
server {
    listen %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    include %home%/%user%/conf/web/%domain%/nginx.forcessl.conf*;
    location /.well-known/acme-challenge/ { root %docroot%; }
    location / { return 301 https://$host$request_uri; }
    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
